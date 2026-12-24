import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from "bun:test";

/** A stand-in OS keychain */
const keychain = new Map<string, string>();
/** Make keychain reads fail, as a locked keychain might */
let keychainReadFails = false;

// Keep the real module's other exports, which other Tauri modules import
const tauriCore = await import("@tauri-apps/api/core");

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async (command: string, args: { key: string; value?: string }) => {
    if (command === "get_secure_storage") {
      if (keychainReadFails) throw new Error("secure storage read failed");
      return keychain.get(args.key) ?? null;
    }
    if (command === "set_secure_storage")
      keychain.set(args.key, args.value ?? "");
    if (command === "delete_secure_storage") keychain.delete(args.key);
    return null;
  },
}));

/** A stand-in Storage */
const storage = (map: Map<string, string>) => ({
  getItem: (key: string) => map.get(key) ?? null,
  setItem: (key: string, value: string) => map.set(key, value),
  removeItem: (key: string) => map.delete(key),
});
const session = new Map<string, string>();
const local = new Map<string, string>();

/** Requests the stand-in gateway received, and how it answers */
const requests: { url: string; authorization: string | null }[] = [];
let gatewayKey = "operator-key";
/** Make the stand-in gateway one with no key, answering everyone */
let keyless = false;

const STUBBED = ["window", "sessionStorage", "localStorage", "fetch"] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
const win: Record<string, unknown> = { location: { hostname: "localhost" } };

let gatewayKeyModule: typeof import("./gatewayKey");
let discovery: ReturnType<typeof import("./discovery").getGatewayDiscovery>;

beforeAll(async () => {
  for (const name of STUBBED)
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.assign(globalThis, {
    window: win,
    sessionStorage: storage(session),
    localStorage: storage(local),
    fetch: async (input: string, init?: RequestInit) => {
      const authorization = new Headers(init?.headers).get("Authorization");
      requests.push({ url: input, authorization });
      if (!keyless && authorization !== `Bearer ${gatewayKey}`)
        return new Response("", { status: 401 });
      return Response.json({ device_id: "gw1", name: "Home", version: "1" });
    },
  });
  gatewayKeyModule = await import("./gatewayKey");
  discovery = (await import("./discovery")).getGatewayDiscovery();
});

afterAll(() => {
  for (const name of STUBBED) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

beforeEach(async () => {
  keychain.clear();
  session.clear();
  local.clear();
  requests.length = 0;
  gatewayKey = "operator-key";
  keyless = false;
  keychainReadFails = false;
  Reflect.deleteProperty(win, "__TAURI_INTERNALS__");
  for (const url of ["http://home:18790", "http://other:18790"])
    await gatewayKeyModule.forgetGatewayKey(url);
});

describe("gateway key storage", () => {
  it("keys one gateway by its origin", async () => {
    const { saveGatewayKey, cachedGatewayKey, gatewayAuthHeaders } =
      gatewayKeyModule;
    await saveGatewayKey("http://HOME:18790/", "operator-key");
    expect(cachedGatewayKey("http://home:18790")).toBe("operator-key");
    // the cloud gateway's same-origin proxy never has a key
    await saveGatewayKey("/gateway", "operator-key");
    expect(cachedGatewayKey("/gateway")).toBeNull();
    expect(gatewayAuthHeaders("/gateway")).toEqual({});
  });

  it("keeps a web key in sessionStorage, never localStorage", async () => {
    const { saveGatewayKey, cachedGatewayKey } = gatewayKeyModule;
    await saveGatewayKey("http://home:18790", " operator-key ");
    expect(cachedGatewayKey("http://home:18790/")).toBe("operator-key");
    expect([...session.values()]).toEqual(["operator-key"]);
    expect(local.size).toBe(0);
    expect(cachedGatewayKey("http://other:18790")).toBeNull();
  });

  it("keeps a native key in the keychain", async () => {
    win.__TAURI_INTERNALS__ = {};
    const { saveGatewayKey, forgetGatewayKey } = gatewayKeyModule;
    await saveGatewayKey("http://home:18790", "operator-key");
    expect([...keychain.values()]).toEqual(["operator-key"]);
    expect(session.size + local.size).toBe(0);
    await forgetGatewayKey("http://home:18790");
    expect(keychain.size).toBe(0);
  });

  it("sends the key in place of a sign-in token", async () => {
    const { saveGatewayKey, gatewayAuthHeaders } = gatewayKeyModule;
    expect(gatewayAuthHeaders("http://home:18790", "jwt")).toEqual({
      Authorization: "Bearer jwt",
    });
    await saveGatewayKey("http://home:18790", "operator-key");
    expect(gatewayAuthHeaders("http://home:18790", "jwt")).toEqual({
      Authorization: "Bearer operator-key",
    });
  });
});

describe("connecting to a keyed gateway", () => {
  it("sends the stored key in a header, never in the URL", async () => {
    await gatewayKeyModule.saveGatewayKey("http://home:18790", "operator-key");
    await discovery.connectTo("http://home:18790");
    expect(discovery.getState().status).toBe("connected");
    // The key goes only to a gateway that asked for it
    expect(requests.map((r) => r.authorization)).toContain(
      "Bearer operator-key",
    );
    for (const request of requests) {
      expect([null, "Bearer operator-key"]).toContain(request.authorization);
      expect(request.url).not.toContain("operator-key");
    }
  });

  it("asks for the key when the gateway needs one", async () => {
    await discovery.connectTo("http://other:18790");
    const state = discovery.getState();
    expect(state).toMatchObject({
      status: "error",
      code: "key_required",
      url: "http://other:18790",
    });
  });

  it("forgets a key the gateway refused, so it is asked for again", async () => {
    await gatewayKeyModule.saveGatewayKey("http://other:18790", "old-key");
    await discovery.connectTo("http://other:18790");
    expect(discovery.getState()).toMatchObject({ code: "key_required" });
    expect(gatewayKeyModule.cachedGatewayKey("http://other:18790")).toBeNull();
    expect(session.size).toBe(0);
  });

  it("never sends or keeps a key for a gateway that has none", async () => {
    keyless = true;
    await gatewayKeyModule.saveGatewayKey("http://home:18790", "operator-key");
    await discovery.connectTo("http://home:18790");
    expect(discovery.getState().status).toBe("connected");
    expect(requests.every((r) => r.authorization === null)).toBe(true);
    expect(gatewayKeyModule.cachedGatewayKey("http://home:18790")).toBeNull();
  });

  it("keeps the stored key when the keychain fails to answer", async () => {
    win.__TAURI_INTERNALS__ = {};
    const locked = "http://locked:18790";
    // Stored on an earlier run, so not loaded yet on this one
    keychain.set(`beacon_gateway_key:${locked}`, "operator-key");
    keychainReadFails = true;

    // Asked for its key, but the stored one is not forgotten
    await discovery.connectTo(locked);
    expect(discovery.getState()).toMatchObject({ code: "key_required" });
    expect([...keychain.values()]).toEqual(["operator-key"]);

    // Once the keychain answers, the key is read again and works
    keychainReadFails = false;
    await discovery.connectTo(locked);
    expect(discovery.getState().status).toBe("connected");
  });
});
