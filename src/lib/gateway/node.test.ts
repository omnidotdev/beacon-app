import { afterAll, beforeAll, describe, expect, it } from "bun:test";

/** A WebSocket stand-in that opens at once and records what is sent */
class FakeSocket {
  static readonly OPEN = 1;
  static opened: FakeSocket[] = [];
  readyState = FakeSocket.OPEN;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: ((error: unknown) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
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

  /** The gateway closes the connection */
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const STUBBED = ["WebSocket", "window", "localStorage"] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
let NodeRegistrationService: typeof import("./node").NodeRegistrationService;

beforeAll(async () => {
  for (const name of STUBBED) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    WebSocket: FakeSocket,
    window: {},
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
  ({ NodeRegistrationService } = await import("./node"));
});

afterAll(() => {
  for (const name of STUBBED) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** The socket opened most recently */
const latest = (): FakeSocket => {
  const socket = FakeSocket.opened.at(-1);
  if (!socket) throw new Error("no socket opened");
  return socket;
};

describe("node registration", () => {
  it("stops reconnecting when the gateway is full", async () => {
    FakeSocket.opened = [];
    const node = new NodeRegistrationService({
      gatewayUrl: "http://localhost:18790",
      reconnectDelay: 1,
    });
    await node.start();
    await settle();

    latest().receive({
      type: "error",
      code: "too_many_nodes",
      message: "this gateway has as many nodes as it takes",
    });
    latest().drop();
    await settle();
    expect(FakeSocket.opened).toHaveLength(1);

    // A manual connect tries again
    await node.start();
    await settle();
    expect(FakeSocket.opened).toHaveLength(2);
    node.stop();
  });

  it("keeps backing off while the gateway opens but never accepts", async () => {
    FakeSocket.opened = [];
    const node = new NodeRegistrationService({
      gatewayUrl: "http://localhost:18790",
      reconnectDelay: 1,
      maxReconnectAttempts: 3,
    });
    await node.start();

    // Each socket opens, then closes before any registration
    for (let attempt = 0; attempt < 6; attempt++) {
      await settle();
      latest().drop();
    }
    await settle();
    expect(FakeSocket.opened).toHaveLength(4);
    node.stop();
  });

  it("answers an invocation with its correlation id", async () => {
    FakeSocket.opened = [];
    const node = new NodeRegistrationService({
      gatewayUrl: "http://localhost:18790",
    });
    await node.start();
    await settle();
    latest().receive({ type: "registered", node_id: "node_1" });

    latest().receive({
      type: "invoke",
      correlation_id: "corr-1",
      command: "no.such.command",
      params: {},
    });
    await settle();

    const response = latest()
      .sent.map((frame) => JSON.parse(frame))
      .find((frame) => frame.type === "invoke_response");
    expect(response).toMatchObject({
      type: "invoke_response",
      correlation_id: "corr-1",
      ok: false,
    });
    node.stop();
  });

  it("resets the backoff once the gateway accepts the node", async () => {
    FakeSocket.opened = [];
    const node = new NodeRegistrationService({
      gatewayUrl: "http://localhost:18790",
      reconnectDelay: 1,
      maxReconnectAttempts: 1,
    });
    await node.start();
    await settle();
    latest().receive({ type: "registered", node_id: "node_1" });
    expect(node.getNodeId()).toBe("node_1");

    latest().drop();
    await settle();
    latest().receive({ type: "registered", node_id: "node_2" });
    latest().drop();
    await settle();
    expect(FakeSocket.opened).toHaveLength(3);
    node.stop();
  });
});
