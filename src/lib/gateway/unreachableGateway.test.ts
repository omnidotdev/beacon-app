import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import type { Message } from "../api/types";

// The app against a self-hosted gateway it could not reach when it started,
// as when Android launches it in the background and blocks its network. A
// later send or a return to the foreground reaches the gateway again, and a
// gateway that stays out of reach is reported as such, never as a sign-in
// problem

const GATEWAY = "http://home.test:18790";

/** A stand-in WebSocket that records every socket the app opens */
class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
    queueMicrotask(() => {
      if (!reachable) {
        // Never opens: the connection fails
        this.readyState = 3;
        this.onerror?.(new Error("unreachable"));
        this.onclose?.();
        return;
      }
      this.onopen?.();
      // The self-hosted gateway takes the socket without a sign-in
      this.receive({ type: "connected", session_id: url.split("/").pop() });
    });
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {}

  /** Deliver a frame from the gateway */
  receive(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

/** A stand-in Storage */
const storage = (map: Map<string, string>) => ({
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => map.set(key, value),
  removeItem: (key: string) => map.delete(key),
});

/** Whether the gateway can be reached (the app's network is allowed) */
let reachable = false;

/** A stand-in for `window` and `document` that can fire events */
const windowEvents = new EventTarget();
const documentEvents = new EventTarget();
const doc = Object.assign(documentEvents, { visibilityState: "hidden" });
const win = Object.assign(windowEvents, {
  location: { hostname: "tauri.localhost", protocol: "http:" },
});

const STUBBED = [
  "WebSocket",
  "window",
  "document",
  "sessionStorage",
  "localStorage",
  "fetch",
] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
const local = new Map<string, string>();

let client: ReturnType<typeof import("./client").createGatewayClient>;
let discovery: ReturnType<typeof import("./discovery").getGatewayDiscovery>;
let GATEWAY_UNREACHABLE_MESSAGE: string;

beforeAll(async () => {
  for (const name of STUBBED)
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  // The gateway this device reached before
  local.set(
    "beacon_last_gateway",
    JSON.stringify({
      id: "gw-home",
      deviceId: "gw-home",
      name: "Home",
      url: GATEWAY,
      version: "1",
      persona: "orin",
      voiceSupported: false,
      tls: false,
      source: "manual",
      discoveredAt: new Date().toISOString(),
    }),
  );
  Object.assign(globalThis, {
    WebSocket: FakeSocket,
    window: win,
    document: doc,
    sessionStorage: storage(new Map()),
    localStorage: storage(local),
    fetch: async () => {
      if (!reachable) throw new TypeError("Failed to fetch");
      return Response.json({
        device_id: "gw-home",
        name: "Home",
        version: "1",
        conversations: [],
      });
    },
  });
  ({ GATEWAY_UNREACHABLE_MESSAGE } = await import("./chatErrorCode"));
  discovery = (await import("./discovery")).getGatewayDiscovery();
  // Its own client: one another test file made first, before `window` was
  // stubbed, never hears the app return
  client = (await import("./client")).createGatewayClient();
});

afterAll(() => {
  client.disconnect?.();
  for (const name of STUBBED) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

/** The app starts with its network blocked, so its connect fails */
const startUnreachable = async () => {
  reachable = false;
  doc.visibilityState = "hidden";
  // A fresh launch: no gateway reached yet (other test files share discovery)
  client.disconnectFromGateway?.();
  await discovery.startDiscovery();
  expect(discovery.getState().status).toBe("error");
  FakeSocket.all = [];
};

beforeEach(startUnreachable);

/** Send `content`, resolving with the reply or the failure */
const send = async (conversationId: string, content: string) => {
  let reply: Message | null = null;
  let failed: [string, string | undefined] | null = null;
  const sending = client.sendMessage(
    conversationId,
    content,
    undefined,
    (message) => {
      reply = message;
    },
    (error, code) => {
      failed = [error, code];
    },
  );
  return {
    sending,
    reply: () => reply as Message | null,
    failed: () => failed as [string, string | undefined] | null,
  };
};

describe("a chat send after the gateway was unreachable at launch", () => {
  it("reaches the gateway again and gets its reply", async () => {
    reachable = true;
    const turn = await send("conv-1", "Hi");
    await turn.sending;
    expect(turn.failed()).toBeNull();

    const socket = FakeSocket.all.at(-1);
    expect(socket?.url).toBe("ws://home.test:18790/ws/chat/conv-1");
    expect(JSON.parse(socket?.sent.at(-1) ?? "{}")).toMatchObject({
      type: "chat",
      content: "Hi",
    });
    socket?.receive({ type: "chat_chunk", content: "Hello" });
    socket?.receive({ type: "chat_complete", message_id: "m1" });
    expect(turn.reply()?.content).toBe("Hello");
  });
});

describe("a chat send while the gateway stays unreachable", () => {
  it("says the gateway can't be reached, not to sign in again", async () => {
    const turn = await send("conv-2", "Hi");
    await turn.sending;
    expect(turn.failed()).toEqual([
      GATEWAY_UNREACHABLE_MESSAGE,
      "gateway_unreachable",
    ]);
    expect(turn.failed()?.[0]).not.toContain("sign in");
  });

  it("never opens a socket to no address", async () => {
    const turn = await send("conv-3", "Hi");
    await turn.sending;
    for (const socket of FakeSocket.all) {
      expect(socket.url).not.toContain("undefined");
    }
  });
});

describe("a socket to a self-hosted gateway that never opens", () => {
  it("says the gateway can't be reached, not to sign in again", async () => {
    // Reached over HTTP, but the chat socket cannot get through
    reachable = true;
    await discovery.reconnect();
    expect(discovery.getState().status).toBe("connected");
    reachable = false;

    const turn = await send("conv-4", "Hi");
    await turn.sending;
    expect(turn.failed()).toEqual([
      GATEWAY_UNREACHABLE_MESSAGE,
      "gateway_unreachable",
    ]);
  });
});

describe("returning to the foreground", () => {
  it("reconnects to the gateway the last connect could not reach", async () => {
    reachable = true;
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await Bun.sleep(10);
    expect(discovery.getState().status).toBe("connected");
  });

  it("does not reconnect after the user disconnected", async () => {
    reachable = true;
    client.disconnectFromGateway?.();
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await Bun.sleep(10);
    expect(discovery.getState().status).toBe("disconnected");
  });
});

describe("coming back online", () => {
  it("reconnects to the gateway", async () => {
    reachable = true;
    doc.visibilityState = "visible";
    win.dispatchEvent(new Event("online"));
    await Bun.sleep(10);
    expect(discovery.getState().status).toBe("connected");
  });
});

describe("a reply still being written when the connection goes", () => {
  /** Send a message on a working connection, noting what the view hears */
  const ask = async (conversationId: string, turnId: string) => {
    reachable = true;
    doc.visibilityState = "visible";
    const heard = {
      reply: null as string | null,
      error: null as string | null,
      restarts: 0,
      detached: 0,
    };
    await client.sendMessage(
      conversationId,
      "Hi",
      undefined,
      (message) => {
        heard.reply = message.content;
      },
      (error) => {
        heard.error = error;
      },
      undefined,
      undefined,
      undefined,
      undefined,
      turnId,
      {
        onRestart: () => {
          heard.restarts++;
        },
        onDetach: () => {
          heard.detached++;
        },
      },
    );
    const socket = FakeSocket.all.at(-1);
    if (!socket) throw new Error("no socket opened");
    return { heard, socket };
  };

  /** The connection drops under the app */
  const drop = (socket: FakeSocket) => {
    socket.readyState = 3;
    socket.onclose?.();
  };

  const lastFrame = (socket?: FakeSocket) =>
    JSON.parse(socket?.sent.at(-1) ?? "{}");

  it("waits for the app to be on screen, then asks for the same reply", async () => {
    const { heard, socket } = await ask("conv-away", "turn-away");
    expect(lastFrame(socket)).toMatchObject({ turn_id: "turn-away" });

    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    drop(socket);
    await Bun.sleep(10);
    expect(FakeSocket.all.at(-1)).toBe(socket);
    expect(heard.error).toBeNull();

    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await Bun.sleep(10);
    const back = FakeSocket.all.at(-1);
    expect(back).not.toBe(socket);
    expect(lastFrame(back)).toMatchObject({
      type: "chat",
      turn_id: "turn-away",
    });
    expect(heard.restarts).toBe(1);
    back?.receive({ type: "chat_chunk", content: "Hello" });
    back?.receive({ type: "chat_complete", message_id: "m" });
    expect(heard).toMatchObject({ reply: "Hello", error: null });
  });

  it("does not trust a connection that looks open after time away", async () => {
    const { heard, socket } = await ask("conv-stale", "turn-stale");
    const now = Date.now;
    try {
      doc.visibilityState = "hidden";
      doc.dispatchEvent(new Event("visibilitychange"));
      Date.now = () => now() + 10_000;
      doc.visibilityState = "visible";
      doc.dispatchEvent(new Event("visibilitychange"));
      await Bun.sleep(10);
    } finally {
      Date.now = now;
    }
    const back = FakeSocket.all.at(-1);
    expect(back).not.toBe(socket);
    expect(lastFrame(back)).toMatchObject({ turn_id: "turn-stale" });
    back?.receive({ type: "chat_complete", message_id: "m" });
    expect(heard.error).toBeNull();
  });

  it("is left to finish when another conversation opens, and picked up later", async () => {
    const { heard } = await ask("conv-left", "turn-left");
    client.connect?.("conv-other");
    await Bun.sleep(5);
    expect(heard).toMatchObject({ detached: 1, error: null });

    let reply: string | null = null;
    await client.resumeReply?.("conv-left", "turn-left", {
      onComplete: (message) => {
        reply = message.content;
      },
    });
    const back = FakeSocket.all.at(-1);
    expect(back?.url).toEndWith("/conv-left");
    expect(lastFrame(back)).toEqual({ type: "resume", turn_id: "turn-left" });
    back?.receive({ type: "chat_chunk", content: "Done meanwhile" });
    back?.receive({ type: "chat_complete", message_id: "m" });
    expect(reply as string | null).toBe("Done meanwhile");
  });

  it("asks once when two views watch it", async () => {
    const { heard, socket } = await ask("conv-two", "turn-two");
    const asked = socket.sent.length;
    let second: string | null = null;
    await client.resumeReply?.("conv-two", "turn-two", {
      onComplete: (message) => {
        second = message.content;
      },
    });
    expect(socket.sent.length).toBe(asked);
    socket.receive({ type: "chat_chunk", content: "Hello" });
    socket.receive({ type: "chat_complete", message_id: "m" });
    expect([heard.reply, second as string | null]).toEqual(["Hello", "Hello"]);
  });

  it("is not asked for again on a connection already bringing it", async () => {
    const { heard, socket } = await ask("conv-found", "turn-found");
    await client.resumeReply?.("conv-found", "turn-found", {});
    const asked = socket.sent.length;
    const pushed: string[] = [];
    const stop = client.onPushedMessage?.((content) => pushed.push(content));

    // The app finds its gateway again while the reply is being written
    await discovery.connectTo(GATEWAY);
    await discovery.connectTo(GATEWAY);
    await Bun.sleep(10);
    expect(FakeSocket.all.at(-1)).toBe(socket);
    expect(socket.sent.length).toBe(asked);
    expect(heard.restarts).toBe(0);

    socket.receive({ type: "chat_chunk", content: "Hello" });
    socket.receive({ type: "chat_complete", message_id: "m" });
    stop?.();
    expect(heard.reply).toBe("Hello");
    expect(pushed).toEqual([]);
  });

  it("is asked for once on a new connection when two views watch it", async () => {
    const { heard, socket } = await ask("conv-both", "turn-both");
    await client.resumeReply?.("conv-both", "turn-both", {});
    drop(socket);
    await Bun.sleep(10);
    const back = FakeSocket.all.at(-1);
    expect(back).not.toBe(socket);
    const asks = back?.sent.filter((frame) => frame.includes("turn-both"));
    expect(asks).toHaveLength(1);
    back?.receive({ type: "chat_chunk", content: "Hello" });
    back?.receive({ type: "chat_complete", message_id: "m" });
    expect(heard.reply).toBe("Hello");
  });

  it("fails plainly when the gateway stays out of reach", async () => {
    const { heard, socket } = await ask("conv-gone", "turn-gone");
    const now = Date.now;
    reachable = false;
    try {
      drop(socket);
      Date.now = () => now() + 120_000;
      await Bun.sleep(1_500);
    } finally {
      Date.now = now;
    }
    expect(heard.error).toBe(GATEWAY_UNREACHABLE_MESSAGE);
  });
});
