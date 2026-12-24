import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from "bun:test";

/** A stand-in OS keychain, and whether it is usable */
const keychain = new Map<string, string>();
let keychainWorks = true;
/** Make only reads fail, as a locked or briefly unreachable keychain might */
let keychainReadFails = false;

// Keep the real module's other exports: the mock applies to every test file,
// and other Tauri modules import them
const tauriCore = await import("@tauri-apps/api/core");

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async (command: string, args: { key: string; value?: string }) => {
    if (!keychainWorks) throw new Error("secure storage unavailable");
    if (command === "get_secure_storage") {
      if (keychainReadFails) throw new Error("secure storage read failed");
      return keychain.get(args.key) ?? null;
    }
    if (command === "set_secure_storage") {
      keychain.set(args.key, args.value ?? "");
      return null;
    }
    if (command === "delete_secure_storage") {
      keychain.delete(args.key);
      return null;
    }
    throw new Error(`unexpected command ${command}`);
  },
}));

/** A stand-in localStorage */
const local = new Map<string, string>();
const localStorageStub = {
  getItem: (key: string) => local.get(key) ?? null,
  setItem: (key: string, value: string) => local.set(key, value),
  removeItem: (key: string) => local.delete(key),
};

const IDENTITY_KEY = "beacon_device_identity";

const { loadOrCreateIdentity } = await import("./identity");

/** Run as the native app (Tauri sets `__TAURI_INTERNALS__`) or the web app */
const asPlatform = (native: boolean) => {
  const win: Record<string, unknown> = {};
  if (native) win.__TAURI_INTERNALS__ = {};
  Object.assign(globalThis, {
    window: win,
    localStorage: localStorageStub,
    navigator: { userAgent: "Linux" },
  });
};

// Bun has its own `navigator` and other test files rely on it, so put back
// whatever these tests replace
const STUBBED = ["window", "localStorage", "navigator"] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();

const restoreGlobals = () => {
  for (const name of STUBBED) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
};

beforeAll(() => {
  for (const name of STUBBED)
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
});

beforeEach(() => {
  keychain.clear();
  local.clear();
  keychainWorks = true;
  keychainReadFails = false;
});

afterEach(restoreGlobals);

afterAll(restoreGlobals);

describe("device identity storage", () => {
  it("keeps the web app's identity in localStorage", async () => {
    asPlatform(false);
    const created = await loadOrCreateIdentity("Web");
    expect(local.has(IDENTITY_KEY)).toBe(true);
    expect(keychain.size).toBe(0);
    expect((await loadOrCreateIdentity("Web")).deviceId).toBe(created.deviceId);
  });

  it("keeps a new native identity in the keychain, not localStorage", async () => {
    asPlatform(true);
    const created = await loadOrCreateIdentity("Desktop");
    expect(keychain.has(IDENTITY_KEY)).toBe(true);
    expect(local.has(IDENTITY_KEY)).toBe(false);
    expect((await loadOrCreateIdentity("Desktop")).deviceId).toBe(
      created.deviceId,
    );
  });

  it("moves a native identity from localStorage into the keychain, keeping its ID", async () => {
    asPlatform(false);
    const legacy = await loadOrCreateIdentity("Desktop");
    asPlatform(true);
    const moved = await loadOrCreateIdentity("Desktop");
    expect(moved.deviceId).toBe(legacy.deviceId);
    expect(local.has(IDENTITY_KEY)).toBe(false);
    expect(JSON.parse(keychain.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      legacy.deviceId,
    );
  });

  it("keeps a native identity in localStorage when the keychain is unusable", async () => {
    asPlatform(false);
    const legacy = await loadOrCreateIdentity("Desktop");
    asPlatform(true);
    keychainWorks = false;
    const loaded = await loadOrCreateIdentity("Desktop");
    expect(loaded.deviceId).toBe(legacy.deviceId);
    expect(local.has(IDENTITY_KEY)).toBe(true);
  });

  it("saves a new native identity to localStorage when the keychain is unusable", async () => {
    asPlatform(true);
    keychainWorks = false;
    const created = await loadOrCreateIdentity("Desktop");
    expect(local.has(IDENTITY_KEY)).toBe(true);
    expect((await loadOrCreateIdentity("Desktop")).deviceId).toBe(
      created.deviceId,
    );
  });

  it("never writes the keychain after a failed read, saving to localStorage", async () => {
    asPlatform(true);
    keychainReadFails = true;
    const created = await loadOrCreateIdentity("Desktop");
    expect(keychain.size).toBe(0);
    expect(JSON.parse(local.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      created.deviceId,
    );
  });

  it("prefers the keychain's identity and removes the localStorage copy", async () => {
    asPlatform(true);
    const inKeychain = await loadOrCreateIdentity("Desktop");
    asPlatform(false);
    keychain.clear();
    const stale = await loadOrCreateIdentity("Desktop");
    keychain.set(IDENTITY_KEY, JSON.stringify(inKeychain));
    asPlatform(true);
    const loaded = await loadOrCreateIdentity("Desktop");
    expect(loaded.deviceId).toBe(inKeychain.deviceId);
    expect(loaded.deviceId).not.toBe(stale.deviceId);
    expect(local.has(IDENTITY_KEY)).toBe(false);
  });

  it("creates one identity when callers load at the same time", async () => {
    asPlatform(true);
    const [first, second] = await Promise.all([
      loadOrCreateIdentity("Desktop"),
      loadOrCreateIdentity("Desktop"),
    ]);
    expect(second.deviceId).toBe(first.deviceId);
    expect(JSON.parse(keychain.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      first.deviceId,
    );
  });
});
