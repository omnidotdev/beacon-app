import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

/** A stand-in OS keychain, and whether it is usable */
const keychain = new Map<string, string>();
let keychainWorks = true;

// Keep the real module's other exports: the mock applies to every test file,
// and other Tauri modules import them
const tauriCore = await import("@tauri-apps/api/core");

mock.module("@tauri-apps/api/core", () => ({
  ...tauriCore,
  invoke: async (command: string, args: { key: string; value?: string }) => {
    if (!keychainWorks) throw new Error("secure storage unavailable");
    if (command === "get_secure_storage") return keychain.get(args.key) ?? null;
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

beforeEach(() => {
  keychain.clear();
  local.clear();
  keychainWorks = true;
});

afterEach(() => {
  for (const key of ["window", "localStorage", "navigator"])
    Reflect.deleteProperty(globalThis, key);
});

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
});
