import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { Message } from "../api/types";

/** A WebSocket stand-in that opens at once and records what is sent */
class FakeSocket {
  static readonly OPEN = 1;
  static last: FakeSocket | null = null;
  readyState = FakeSocket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.last = this;
    queueMicrotask(() => this.onopen?.());
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {}

  /** Deliver a frame from the gateway */
  receive(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }

  /** The connection drops */
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const STUBBED = ["WebSocket", "window", "localStorage"] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
let getGatewayClient: typeof import("./client").getGatewayClient;

beforeAll(async () => {
  for (const name of STUBBED) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    WebSocket: FakeSocket,
    window: { location: { hostname: "beacon.omni.dev", protocol: "https:" } },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
  ({ getGatewayClient } = await import("./client"));
});

afterAll(() => {
  getGatewayClient().disconnect?.();
  for (const name of STUBBED) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

/** Wait for something the client does on its own time, such as reconnecting */
const until = async (happened: () => boolean) => {
  for (let tries = 0; !happened(); tries++) {
    if (tries > 400) throw new Error("did not happen in time");
    await Bun.sleep(5);
  }
};

/** Wait for the socket that takes over from `lost`, and what it was sent */
const reconnected = async (lost: FakeSocket, sid: string, frames: number) => {
  await until(() => FakeSocket.last !== lost);
  const socket = FakeSocket.last;
  if (!socket) throw new Error("no socket opened");
  await Bun.sleep(1);
  const before = socket.sent.length;
  socket.receive({ type: "connected", session_id: sid });
  await until(() => socket.sent.length >= before + frames);
  return socket;
};

/** Connect the client to `conversationId` and confirm its sign-in */
const connect = async (conversationId: string): Promise<FakeSocket> => {
  getGatewayClient().connect?.(conversationId);
  await Promise.resolve();
  const socket = FakeSocket.last;
  if (!socket) throw new Error("no socket opened");
  socket.receive({ type: "connected", session_id: conversationId });
  return socket;
};

/** Send `content` and resolve with the reply once the gateway completes it */
const send = async (conversationId: string, content: string) => {
  let reply: Message | null = null;
  let failed: string | null = null;
  await getGatewayClient().sendMessage(
    conversationId,
    content,
    undefined,
    (message) => {
      reply = message;
    },
    (error) => {
      failed = error;
    },
  );
  return {
    reply: () => reply as Message | null,
    failed: () => failed as string | null,
  };
};

describe("a result the gateway delivers on its own", () => {
  it("is its own message, never the start of the next reply", async () => {
    const pushed: [string, string | null][] = [];
    const stop = getGatewayClient().onPushedMessage?.(
      (content, conversationId) => pushed.push([content, conversationId]),
    );
    const socket = await connect("conv-1");

    // A scheduled run's result arrives while no reply is streaming
    socket.receive({ type: "chat_chunk", content: "Your daily summary" });
    expect(pushed).toEqual([["Your daily summary", "conv-1"]]);

    // The next reply holds only its own words
    const turn = await send("conv-1", "Hi");
    socket.receive({ type: "chat_chunk", content: "Hello" });
    socket.receive({ type: "chat_complete", message_id: "m1" });
    expect(turn.reply()?.content).toBe("Hello");
    expect(pushed).toEqual([["Your daily summary", "conv-1"]]);
    stop?.();
  });
});

describe("a pushed frame", () => {
  it("is never part of the reply streaming when it arrives", async () => {
    const pushed: [string, string | null][] = [];
    const stop = getGatewayClient().onPushedMessage?.(
      (content, conversationId) => pushed.push([content, conversationId]),
    );
    const socket = await connect("conv-3");

    const turn = await send("conv-3", "Hi");
    socket.receive({ type: "chat_chunk", content: "Hel" });
    socket.receive({
      type: "pushed",
      conversation_id: "conv-3",
      content: "Your weekly summary",
    });
    socket.receive({ type: "chat_chunk", content: "lo" });
    socket.receive({ type: "chat_complete", message_id: "m3" });

    expect(turn.reply()?.content).toBe("Hello");
    expect(pushed).toEqual([["Your weekly summary", "conv-3"]]);
    stop?.();
  });

  it("goes to the conversation the gateway kept it in", async () => {
    const pushed: [string, string | null][] = [];
    const stop = getGatewayClient().onPushedMessage?.(
      (content, conversationId) => pushed.push([content, conversationId]),
    );
    const socket = await connect("conv-4");

    // Kept in the chat open when the run started, since switched away from
    socket.receive({
      type: "pushed",
      conversation_id: "conv-earlier",
      content: "Done",
    });
    // Kept in no chat: it goes to the one open
    socket.receive({ type: "pushed", conversation_id: null, content: "Also" });

    expect(pushed).toEqual([
      ["Done", "conv-earlier"],
      ["Also", "conv-4"],
    ]);
    stop?.();
  });
});

describe("a reply cut off by a lost connection", () => {
  it("is asked for again and never repeats what it already said", async () => {
    const first = await connect("conv-2");
    const turn = await send("conv-2", "Tell me a story");
    first.receive({ type: "chat_chunk", content: "Once upon" });
    first.drop();
    const second = await reconnected(first, "conv-2", 1);
    second.receive({ type: "chat_chunk", content: "Once upon a time" });
    second.receive({ type: "chat_complete", message_id: "m2" });
    expect(turn.failed()).toBeNull();
    expect(turn.reply()?.content).toBe("Once upon a time");
  });
});

describe("a reply shown as it is written", () => {
  it("is asked for live and starts over when the gateway says so", async () => {
    const socket = await connect("conv-live");
    let restarts = 0;
    let reply: Message | null = null;
    await getGatewayClient().sendMessage(
      "conv-live",
      "Hi",
      undefined,
      (message) => {
        reply = message;
      },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      "turn-live",
      { onTextRestart: () => restarts++, replaces: "g0" },
    );
    expect(JSON.parse(socket.sent.at(-1) ?? "")).toMatchObject({
      type: "chat",
      turn_id: "turn-live",
      live: true,
      replaces: "g0",
    });

    socket.receive({ type: "chat_chunk", content: "Hal" });
    socket.receive({ type: "chat_restart" });
    socket.receive({ type: "chat_chunk", content: "Hello" });
    socket.receive({ type: "chat_complete", message_id: "g1" });
    expect(restarts).toBe(1);
    expect(reply).toMatchObject({ content: "Hello", gatewayId: "g1" });
  });

  it("can be stopped, on a new connection too", async () => {
    const first = await connect("conv-stop");
    const turnId = "turn-stop";
    const { sendMessage, stopReply } = getGatewayClient();
    const rest = [undefined, undefined, undefined, undefined, undefined];
    await sendMessage("conv-stop", "Hi", ...rest, undefined, undefined, turnId);
    stopReply?.(turnId);
    const stop = { type: "stop", turn_id: turnId };
    expect(JSON.parse(first.sent.at(-1) ?? "")).toEqual(stop);

    first.drop();
    const second = await reconnected(first, "conv-stop", 2);
    expect(JSON.parse(second.sent.at(-1) ?? "")).toEqual(stop);
    second.receive({ type: "chat_complete", message_id: "g2" });
  });
});

describe("what a gateway can do", () => {
  it("is known once connected, and nothing on an older one", async () => {
    const client = getGatewayClient();
    let changes = 0;
    const leave = client.onFeaturesChange?.(() => changes++);
    const socket = await connect("conv-older");
    expect(client.hasFeature?.("stop")).toBe(false);
    socket.receive({
      type: "connected",
      session_id: "conv-older",
      features: ["stop", "replace"],
    });
    expect(client.hasFeature?.("stop")).toBe(true);
    expect(client.hasFeature?.("replace")).toBe(true);
    expect(changes).toBe(2);
    leave?.();
  });
});
