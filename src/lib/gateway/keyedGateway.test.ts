import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";

// The app against a self-hosted gateway that has `BEACON_API_KEY` set: every
// request and socket carries the key alone, and a refused key is forgotten
// so the app asks for it again

const GATEWAY = "http://keyed.test:18790";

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

/** A stand-in Storage */
const storage = (map: Map<string, string>) => ({
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => map.set(key, value),
  removeItem: (key: string) => map.delete(key),
});

/** Requests the stand-in gateway received, and the key it accepts */
const requests: { url: string; headers: Headers }[] = [];
let acceptedKey = "operator-key";

const STUBBED = [
  "WebSocket",
  "window",
  "sessionStorage",
  "localStorage",
  "fetch",
] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
const win: Record<string, unknown> = {
  location: { hostname: "localhost", protocol: "http:" },
};

let client: ReturnType<typeof import("./client").getGatewayClient>;
let discovery: ReturnType<typeof import("./discovery").getGatewayDiscovery>;
let keys: typeof import("./gatewayKey");
let gatewayFetch: typeof import("./gatewayFetch").gatewayFetch;

beforeAll(async () => {
  for (const name of STUBBED)
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.assign(globalThis, {
    WebSocket: FakeSocket,
    window: win,
    sessionStorage: storage(new Map()),
    localStorage: storage(new Map()),
    fetch: async (input: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      requests.push({ url: input, headers });
      if (headers.get("Authorization") !== `Bearer ${acceptedKey}`)
        return new Response("", { status: 401 });
      return Response.json({
        device_id: "gw-keyed",
        name: "Home",
        version: "1",
        sessions: [],
        text: "hello",
      });
    },
  });
  keys = await import("./gatewayKey");
  discovery = (await import("./discovery")).getGatewayDiscovery();
  client = (await import("./client")).getGatewayClient();
  ({ gatewayFetch } = await import("./gatewayFetch"));
});

afterAll(() => {
  client.disconnect?.();
  for (const name of STUBBED) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

beforeEach(async () => {
  Reflect.deleteProperty(win, "__TAURI_INTERNALS__");
  acceptedKey = "operator-key";
  client.setAccessToken?.("sign-in-token");
  await keys.saveGatewayKey(GATEWAY, "operator-key");
  await discovery.connectTo(GATEWAY);
  expect(discovery.getState().status).toBe("connected");
  requests.length = 0;
  FakeSocket.all = [];
});

/** The gateway now wants a different key, so the stored one is refused */
const rotateKey = () => {
  acceptedKey = "rotated-key";
};

const expectKeyRequired = () => {
  expect(keys.cachedGatewayKey(GATEWAY)).toBeNull();
  const state = discovery.getState();
  expect(state.status === "error" && state.code).toBe("key_required");
};

describe("requests to a keyed gateway", () => {
  it("carry the key alone, never the sign-in token", async () => {
    await client.getConversations();
    const [request] = requests;
    expect(request?.headers.get("Authorization")).toBe("Bearer operator-key");
    expect(request?.url).not.toContain("operator-key");
  });

  it("forget a refused key and ask for it again", async () => {
    rotateKey();
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expectKeyRequired();
  });
});

describe("transcription on a keyed gateway", () => {
  it("sends the key alone", async () => {
    expect(await client.transcribe?.(new Blob(["audio"]))).toBe("hello");
    expect(requests[0]?.headers.get("Authorization")).toBe(
      "Bearer operator-key",
    );
  });

  it("forgets a refused key and asks for it again", async () => {
    rotateKey();
    await expect(
      client.transcribe?.(new Blob(["audio"])),
    ).rejects.toBeInstanceOf(keys.GatewayKeyRequiredError);
    expectKeyRequired();
  });
});

describe("gatewayFetch on a keyed gateway", () => {
  it("replaces the caller's token with the key, in one header", async () => {
    await gatewayFetch("/api/billing/plan", {
      headers: {
        authorization: "Bearer sign-in-token",
        "Content-Type": "text/plain",
      },
    });
    const [request] = requests;
    expect(request?.headers.get("Authorization")).toBe("Bearer operator-key");
    expect(request?.headers.get("Content-Type")).toBe("text/plain");
  });

  it("forgets a refused key and asks for it again", async () => {
    rotateKey();
    await expect(gatewayFetch("/api/billing/plan")).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expectKeyRequired();
  });
});

describe("the chat socket on a keyed gateway", () => {
  it("sends the key in its first frame, never in the URL", async () => {
    client.connect?.("conv-keyed");
    await Promise.resolve();
    const [socket] = FakeSocket.all;
    expect(socket?.url).toBe("ws://keyed.test:18790/ws/chat/conv-keyed");
    expect(JSON.parse(socket?.sent[0] ?? "{}")).toEqual({
      type: "auth",
      token: "operator-key",
    });
  });

  it("forgets a refused key and stops reconnecting with it", async () => {
    client.connect?.("conv-refused");
    await Promise.resolve();
    const [socket] = FakeSocket.all;
    socket?.receive({
      type: "error",
      code: "auth_required",
      message: "This gateway needs its API key.",
    });
    socket?.drop();
    await Bun.sleep(10);
    expectKeyRequired();

    // Past the first reconnect delay, no new socket opened for it
    await Bun.sleep(1100);
    const opened = FakeSocket.all.filter((s) =>
      s.url.endsWith("/conv-refused"),
    );
    expect(opened).toHaveLength(1);
  });
});

describe("node registration on a keyed gateway", () => {
  it("is skipped, since the node socket cannot send the key's header", async () => {
    win.__TAURI_INTERNALS__ = {};
    discovery.disconnect();
    await discovery.connectTo(GATEWAY);
    await Bun.sleep(10);
    expect(FakeSocket.all.some((s) => s.url.includes("/ws/node"))).toBe(false);
  });
});
