import { beforeAll, describe, expect, it } from "bun:test";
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
}

let getGatewayClient: typeof import("./client").getGatewayClient;

beforeAll(async () => {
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

describe("a result the gateway delivers on its own", () => {
  it("is its own message, never the start of the next reply", async () => {
    const client = getGatewayClient();
    const pushed: string[] = [];
    client.onPushedMessage?.((content) => pushed.push(content));

    client.connect?.("conv-1");
    await Promise.resolve();
    const socket = FakeSocket.last;
    if (!socket) throw new Error("no socket opened");
    socket.receive({ type: "connected", session_id: "conv-1" });

    // A scheduled run's result arrives while no reply is streaming
    socket.receive({ type: "chat_chunk", content: "Your daily summary" });
    expect(pushed).toEqual(["Your daily summary"]);

    // The next reply holds only its own words
    let reply: Message | null = null;
    await client.sendMessage("conv-1", "Hi", undefined, (message) => {
      reply = message;
    });
    socket.receive({ type: "chat_chunk", content: "Hello" });
    socket.receive({ type: "chat_complete", message_id: "m1" });
    expect(reply).not.toBeNull();
    expect((reply as unknown as Message).content).toBe("Hello");
    expect(pushed).toEqual(["Your daily summary"]);
  });
});
