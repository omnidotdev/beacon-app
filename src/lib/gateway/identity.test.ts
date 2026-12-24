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
/** Keychain reads so far */
let keychainReads = 0;

// Keep the real module's other exports: the mock applies to every test file,
// and other Tauri modules import them
const tauriCore = await import("@tauri-apps/api/core");

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async (command: string, args: { key: string; value?: string }) => {
    if (!keychainWorks) throw new Error("secure storage unavailable");
    if (command === "get_secure_storage") {
      keychainReads++;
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
/** Make the next localStorage write fail, as a full storage quota does */
let localWriteFails = false;
const localStorageStub = {
  getItem: (key: string) => local.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (localWriteFails) {
      localWriteFails = false;
      throw new Error("quota exceeded");
    }
    local.set(key, value);
  },
  removeItem: (key: string) => local.delete(key),
};

const IDENTITY_KEY = "beacon_device_identity";

const { forgetLoadedIdentity, loadOrCreateIdentity } = await import(
  "./identity"
);

/**
 * Start a fresh run of the native app (Tauri sets `__TAURI_INTERNALS__`) or
 * the web app, which reads its identity from storage again
 */
const launch = (native: boolean) => {
  forgetLoadedIdentity();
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
  keychainReads = 0;
  localWriteFails = false;
});

afterEach(restoreGlobals);

afterAll(restoreGlobals);

describe("device identity storage", () => {
  it("keeps the web app's identity in localStorage", async () => {
    launch(false);
    const created = await loadOrCreateIdentity("Web");
    expect(local.has(IDENTITY_KEY)).toBe(true);
    expect(keychain.size).toBe(0);
    launch(false);
    expect((await loadOrCreateIdentity("Web")).deviceId).toBe(created.deviceId);
  });

  it("keeps a new native identity in the keychain, not localStorage", async () => {
    launch(true);
    const created = await loadOrCreateIdentity("Desktop");
    expect(keychain.has(IDENTITY_KEY)).toBe(true);
    expect(local.has(IDENTITY_KEY)).toBe(false);
    launch(true);
    expect((await loadOrCreateIdentity("Desktop")).deviceId).toBe(
      created.deviceId,
    );
  });

  it("moves a native identity from localStorage into the keychain, keeping its ID", async () => {
    launch(false);
    const legacy = await loadOrCreateIdentity("Desktop");
    launch(true);
    const moved = await loadOrCreateIdentity("Desktop");
    expect(moved.deviceId).toBe(legacy.deviceId);
    expect(local.has(IDENTITY_KEY)).toBe(false);
    expect(JSON.parse(keychain.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      legacy.deviceId,
    );
  });

  it("keeps a native identity in localStorage when the keychain is unusable", async () => {
    launch(false);
    const legacy = await loadOrCreateIdentity("Desktop");
    launch(true);
    keychainWorks = false;
    const loaded = await loadOrCreateIdentity("Desktop");
    expect(loaded.deviceId).toBe(legacy.deviceId);
    expect(local.has(IDENTITY_KEY)).toBe(true);
  });

  it("saves a new native identity to localStorage when the keychain is unusable", async () => {
    launch(true);
    keychainWorks = false;
    const created = await loadOrCreateIdentity("Desktop");
    expect(local.has(IDENTITY_KEY)).toBe(true);
    launch(true);
    expect((await loadOrCreateIdentity("Desktop")).deviceId).toBe(
      created.deviceId,
    );
  });

  it("never writes the keychain after a failed read, saving to localStorage", async () => {
    launch(true);
    keychainReadFails = true;
    const created = await loadOrCreateIdentity("Desktop");
    expect(keychain.size).toBe(0);
    expect(JSON.parse(local.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      created.deviceId,
    );
  });

  it("prefers the keychain's identity and removes the localStorage copy", async () => {
    launch(true);
    const inKeychain = await loadOrCreateIdentity("Desktop");
    launch(false);
    keychain.clear();
    const stale = await loadOrCreateIdentity("Desktop");
    keychain.set(IDENTITY_KEY, JSON.stringify(inKeychain));
    launch(true);
    const loaded = await loadOrCreateIdentity("Desktop");
    expect(loaded.deviceId).toBe(inKeychain.deviceId);
    expect(loaded.deviceId).not.toBe(stale.deviceId);
    expect(local.has(IDENTITY_KEY)).toBe(false);
  });

  it("creates one identity when callers load at the same time", async () => {
    launch(true);
    const [first, second] = await Promise.all([
      loadOrCreateIdentity("Desktop"),
      loadOrCreateIdentity("Desktop"),
    ]);
    expect(second.deviceId).toBe(first.deviceId);
    expect(JSON.parse(keychain.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      first.deviceId,
    );
  });

  it("keeps the localStorage copy when the keychain entry is corrupt", async () => {
    launch(false);
    const legacy = await loadOrCreateIdentity("Desktop");
    keychain.set(IDENTITY_KEY, "{not json");
    launch(true);
    const loaded = await loadOrCreateIdentity("Desktop");
    expect(loaded.deviceId).toBe(legacy.deviceId);
    // the readable copy replaces the corrupt entry
    expect(JSON.parse(keychain.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      legacy.deviceId,
    );
  });

  it("keeps one identity for the rest of the run, reading the keychain once", async () => {
    launch(true);
    const first = await loadOrCreateIdentity("Desktop");
    keychain.clear();
    const later = await loadOrCreateIdentity("Desktop");
    expect(later.deviceId).toBe(first.deviceId);
    expect(keychainReads).toBe(1);
  });

  it("tries again after a load that failed", async () => {
    launch(false);
    localWriteFails = true;
    await expect(loadOrCreateIdentity("Web")).rejects.toThrow("quota exceeded");
    const created = await loadOrCreateIdentity("Web");
    expect(JSON.parse(local.get(IDENTITY_KEY) ?? "{}").deviceId).toBe(
      created.deviceId,
    );
  });
});
