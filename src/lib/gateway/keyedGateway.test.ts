import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  mock,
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
/** Run while a request is in flight, before the gateway answers */
let whileInFlight: (() => Promise<void>) | null = null;
/** How something other than the gateway answers a request without a key */
let keylessAnswer: (() => Response) | null = null;
const session = new Map<string, string>();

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
    sessionStorage: storage(session),
    localStorage: storage(new Map()),
    fetch: async (input: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      requests.push({ url: input, headers });
      await whileInFlight?.();
      if (keylessAnswer && !headers.has("Authorization"))
        return keylessAnswer();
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
  whileInFlight = null;
  keylessAnswer = null;
  client.setTokenRefresher?.(null);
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

  it("keep a key entered while a refusal of the old one was in flight", async () => {
    rotateKey();
    whileInFlight = async () => {
      whileInFlight = null;
      await keys.saveGatewayKey(GATEWAY, "rotated-key");
    };
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expect(keys.cachedGatewayKey(GATEWAY)).toBe("rotated-key");
    expect(discovery.getState().status).toBe("connected");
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

describe("a chat socket the gateway refuses without a key sent", () => {
  it("neither forgets anything nor asks for a key", async () => {
    // A gateway reached by its address that wants a sign-in, not a key
    await keys.forgetGatewayKey(GATEWAY);
    client.connect?.("conv-signin");
    await Promise.resolve();
    const [socket] = FakeSocket.all;
    expect(JSON.parse(socket?.sent[0] ?? "{}").token).toBe("sign-in-token");
    socket?.receive({
      type: "error",
      code: "auth_required",
      message: "Authentication required. Please sign in.",
    });
    socket?.drop();
    await Bun.sleep(10);
    expect(discovery.getState().status).toBe("connected");
  });
});

describe("a chat send the keyed gateway refuses", () => {
  it("says the gateway needs its key, not a new sign-in", async () => {
    let failed: string | null = null;
    const sending = client.sendMessage(
      "conv-send",
      "Hi",
      undefined,
      undefined,
      (error) => {
        failed = error;
      },
    );
    await Bun.sleep(10);
    const socket = FakeSocket.all.find((s) => s.url.endsWith("/conv-send"));
    socket?.receive({
      type: "error",
      code: "auth_required",
      message: "This gateway needs its API key.",
    });
    socket?.drop();
    await sending;
    expect(failed as string | null).toBe("This gateway needs its API key.");
  });
});

describe("node registration on a keyed gateway", () => {
  it("sends the key as the node socket's first frame, never in the URL", async () => {
    win.__TAURI_INTERNALS__ = {};
    discovery.disconnect();
    await discovery.connectTo(GATEWAY);
    await Bun.sleep(10);
    const node = FakeSocket.all.find((s) => s.url.endsWith("/ws/node"));
    expect(node?.url).toBe("ws://keyed.test:18790/ws/node");
    expect(JSON.parse(node?.sent[0] ?? "{}")).toEqual({
      type: "auth",
      token: "operator-key",
    });
    expect(JSON.parse(node?.sent[1] ?? "{}").type).toBe("register");

    // A refused key is forgotten and asked for again
    node?.receive({ type: "error", code: "auth_required" });
    node?.drop();
    await Bun.sleep(10);
    expectKeyRequired();
    discovery.disconnect();
  });
});

describe("a chat send refused while a sign-in token could be refreshed", () => {
  it("never falls back to the sign-in token", async () => {
    client.setTokenRefresher?.(async () => "fresh-sign-in-token");
    let failed: string | null = null;
    const sending = client.sendMessage(
      "conv-refresh",
      "Hi",
      undefined,
      undefined,
      (error) => {
        failed = error;
      },
    );
    await Bun.sleep(10);
    const [socket] = FakeSocket.all;
    socket?.receive({
      type: "error",
      code: "auth_required",
      message: "This gateway needs its API key.",
    });
    socket?.drop();
    await sending;
    expect(failed as string | null).toBe("This gateway needs its API key.");

    // Past the first reconnect delay, still only the socket that sent the key
    await Bun.sleep(1100);
    const opened = FakeSocket.all.filter((s) =>
      s.url.endsWith("/conv-refresh"),
    );
    expect(opened).toHaveLength(1);
    expect(
      opened.flatMap((s) => s.sent.map((frame) => JSON.parse(frame).token)),
    ).not.toContain("fresh-sign-in-token");
  });
});

describe("a connect in flight when a key is saved", () => {
  it("keeps the new key when the older keyless probe is refused", async () => {
    await keys.forgetGatewayKey(GATEWAY);
    whileInFlight = async () => {
      whileInFlight = null;
      await keys.saveGatewayKey(GATEWAY, "operator-key");
    };
    await discovery.connectTo(GATEWAY);
    expect(keys.cachedGatewayKey(GATEWAY)).toBe("operator-key");
  });
});

describe("skipping Setup for a gateway that asks for its key", () => {
  it("is not undone, while a new refusal still asks again", async () => {
    rotateKey();
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expectKeyRequired();

    // The app opens after Skip with the gateway still asking
    discovery.dismissKeyPrompt();
    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    expect(asked).toEqual([]);

    // Entering the new key and having it refused later asks again
    await keys.saveGatewayKey(GATEWAY, "rotated-key");
    await discovery.connectTo(GATEWAY);
    acceptedKey = "rotated-again";
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expect(asked).toEqual([GATEWAY]);
    stop();
  });
});

describe("a gateway that asked for its key before the app's page opened", () => {
  it("still sends the user to Setup", async () => {
    rotateKey();
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    // The page opens only now, after the request was made
    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    expect(asked).toEqual([GATEWAY]);
    stop();
  });
});

/** Send a message in `conversationId`, resolving with the error it got */
const sendAndFail = async (conversationId: string): Promise<string | null> => {
  let failed: string | null = null;
  await client.sendMessage(conversationId, "Hi", undefined, undefined, (e) => {
    failed = e;
  });
  return failed;
};

/** The tokens the chat sockets opened so far sent in their first frames */
const chatTokens = () =>
  FakeSocket.all
    .filter((s) => s.url.includes("/ws/chat/"))
    .flatMap((s) => s.sent.map((frame) => JSON.parse(frame).token));

describe("chat after the key was refused somewhere else", () => {
  it("never sends the sign-in token after gatewayFetch is refused", async () => {
    client.setTokenRefresher?.(async () => "fresh-sign-in-token");
    rotateKey();
    await expect(gatewayFetch("/api/billing/plan")).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expect(await sendAndFail("conv-after-fetch")).toBe(
      "This gateway needs its API key.",
    );
    expect(chatTokens()).not.toContain("sign-in-token");
    expect(chatTokens()).not.toContain("fresh-sign-in-token");
  });

  it("never sends the sign-in token after the node socket is refused", async () => {
    client.setTokenRefresher?.(async () => "fresh-sign-in-token");
    win.__TAURI_INTERNALS__ = {};
    discovery.disconnect();
    await discovery.connectTo(GATEWAY);
    await Bun.sleep(10);
    const node = FakeSocket.all.find((s) => s.url.endsWith("/ws/node"));
    node?.receive({ type: "error", code: "auth_required" });
    node?.drop();
    await Bun.sleep(10);
    expectKeyRequired();

    expect(await sendAndFail("conv-after-node")).toBe(
      "This gateway needs its API key.",
    );
    expect(chatTokens()).not.toContain("sign-in-token");
    expect(chatTokens()).not.toContain("fresh-sign-in-token");
    discovery.disconnect();
  });
});

describe("the moment a key is refused", () => {
  it("asks for the key before storage finishes forgetting it", async () => {
    const forgetting = discovery.keyRefused(GATEWAY, "operator-key");
    // No await yet: a chat send now must already see the refusal
    expectKeyRequired();
    expect(await sendAndFail("conv-gap")).toBe(
      "This gateway needs its API key.",
    );
    await forgetting;
    expect(chatTokens()).not.toContain("sign-in-token");
  });
});

describe("Skip during Setup's own connect", () => {
  it("holds when the connect then asks for the key", async () => {
    rotateKey();
    // The user skips while the probe is in flight
    whileInFlight = async () => {
      whileInFlight = null;
      discovery.dismissKeyPrompt();
    };
    await discovery.connectTo(GATEWAY);
    expectKeyRequired();
    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    expect(asked).toEqual([]);
    stop();
  });
});

describe("a dismissed key prompt", () => {
  const OTHER = "http://other.test:18790";

  /** Refuse the stored key, putting the gateway in key_required */
  const refuse = async () => {
    rotateKey();
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expectKeyRequired();
  };

  it("survives reconnecting to the same gateway, which asks again", async () => {
    await refuse();
    discovery.dismissKeyPrompt();
    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    // connecting, then key_required again
    await discovery.connectTo(GATEWAY);
    expectKeyRequired();
    expect(asked).toEqual([]);
    stop();
  });

  it("ends with a successful connect, so a later refusal asks", async () => {
    await refuse();
    discovery.dismissKeyPrompt();
    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    await keys.saveGatewayKey(GATEWAY, "rotated-key");
    await discovery.connectTo(GATEWAY);
    expect(discovery.getState().status).toBe("connected");
    acceptedKey = "rotated-again";
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expect(asked).toEqual([GATEWAY]);
    stop();
  });

  it("ends with a different failure, so a later refusal asks", async () => {
    await refuse();
    discovery.dismissKeyPrompt();
    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    // The gateway is unreachable for a moment
    keylessAnswer = () => new Response("", { status: 503 });
    await discovery.connectTo(GATEWAY);
    expect(discovery.getState()).toMatchObject({ status: "error" });
    expect(asked).toEqual([]);
    keylessAnswer = null;
    await discovery.connectTo(GATEWAY);
    expect(asked).toEqual([GATEWAY]);
    stop();
  });

  it("made while discovering covers only the first gateway that asks", async () => {
    await keys.forgetGatewayKey(GATEWAY);
    // Skip while discovery has not yet reached a gateway; it then reaches
    // the last one used, which asks for its key
    const discovering = discovery.startDiscovery();
    expect(discovery.getState().status).toBe("discovering");
    discovery.dismissKeyPrompt();
    await discovering;
    expectKeyRequired();

    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    expect(asked).toEqual([]);

    // Another gateway asking afterwards is not covered by that Skip
    await discovery.connectTo(OTHER);
    expect(asked).toEqual([OTHER]);
    stop();
  });
});

describe("refusals from more than one gateway", () => {
  it("keep each gateway on its key", async () => {
    rotateKey();
    await expect(gatewayFetch("/api/billing/plan")).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    // Another keyed gateway asks for its key too
    await discovery.connectTo("http://other.test:18790");
    expect(discovery.getState()).toMatchObject({
      code: "key_required",
      url: "http://other.test:18790",
    });
    // The first gateway still gets no sign-in token
    expect(await sendAndFail("conv-two")).toBe(
      "This gateway needs its API key.",
    );
    expect(chatTokens()).not.toContain("sign-in-token");
  });
});

describe("something other than the gateway answering without the key", () => {
  it("never wipes the stored key when the answer is not a gateway", async () => {
    keylessAnswer = () =>
      new Response("<html>Sign in to the network</html>", {
        headers: { "Content-Type": "text/html" },
      });
    await discovery.connectTo(GATEWAY);
    expect(discovery.getState().status).toBe("error");
    expect([...session.values()]).toContain("operator-key");
    expect(keys.cachedGatewayKey(GATEWAY)).toBe("operator-key");
  });

  it("only sets the key aside when another gateway answers", async () => {
    keylessAnswer = () => Response.json({ device_id: "someone-else" });
    await discovery.connectTo(GATEWAY);
    expect(keys.cachedGatewayKey(GATEWAY)).toBeNull();
    expect([...session.values()]).toContain("operator-key");
  });

  it("forgets the key once the known gateway answers without it", async () => {
    keylessAnswer = () => Response.json({ device_id: "gw-keyed" });
    await discovery.connectTo(GATEWAY);
    expect(keys.cachedGatewayKey(GATEWAY)).toBeNull();
    expect([...session.values()]).not.toContain("operator-key");
  });
});

describe("the Setup page when the gateway asks for its key", () => {
  it("shows the gateway step with the form open on the gateway's address", async () => {
    const { keyPrompt } = await import("./setupFlow");
    rotateKey();
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    expect(keyPrompt(discovery.getState())).toEqual({
      step: "gateway",
      url: GATEWAY,
    });
    expect(keyPrompt({ status: "discovering" })).toBeNull();
  });

  it("offers Skip for now on the gateway step", async () => {
    // Render the page outside a router: the route returns its options
    const router = await import("@tanstack/react-router");
    mock.module("@tanstack/react-router", () => ({
      ...router,
      createFileRoute: () => (options: object) => ({ options }),
      useNavigate: () => () => {},
    }));
    // Sign-in needs the app's auth settings, which tests do not have
    mock.module("@/lib/auth/signIn", () => ({ default: () => {} }));
    const { Route } = await import("@/routes/_public/setup");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const Page = Route.options.component;
    if (!Page) throw new Error("the setup route has no component");
    const html = renderToStaticMarkup(createElement(Page));
    expect(html).toContain("Connect to Gateway");
    expect(html).toContain("Skip for now");
  });

  it("lets Skip leave Setup without being sent back", async () => {
    const { skipSetup } = await import("./setupFlow");
    rotateKey();
    await expect(client.getConversations()).rejects.toBeInstanceOf(
      keys.GatewayKeyRequiredError,
    );
    let leftSetup = false;
    skipSetup(() => {
      leftSetup = true;
    });
    expect(leftSetup).toBe(true);
    const asked: (string | undefined)[] = [];
    const stop = discovery.onKeyRequired((url) => asked.push(url));
    expect(asked).toEqual([]);
    stop();
  });
});

