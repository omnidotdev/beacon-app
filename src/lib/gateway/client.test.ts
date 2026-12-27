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
    await Bun.sleep(5);

    const second = FakeSocket.last;
    if (!second || second === first) throw new Error("did not reconnect");
    second.receive({ type: "connected", session_id: "conv-2" });
    await Bun.sleep(5);
    second.receive({ type: "chat_chunk", content: "Once upon a time" });
    second.receive({ type: "chat_complete", message_id: "m2" });
    expect(turn.failed()).toBeNull();
    expect(turn.reply()?.content).toBe("Once upon a time");
  });
});
