import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";

const STUBBED = ["window", "localStorage"] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
const store = new Map<string, string>();
let loadOrCreateIdentity: typeof import("./identity").loadOrCreateIdentity;
// The real module, put back afterward: a module mock reaches every test file
const tauriCore = await import("@tauri-apps/api/core");

beforeAll(async () => {
  for (const name of STUBBED) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  // A native app whose secure storage is not available
  mock.module("@tauri-apps/api/core", () => ({
    ...tauriCore,
    invoke: async () => {
      throw new Error("secure storage is not available");
    },
  }));
  Object.assign(globalThis, {
    window: { __TAURI__: {} },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
  ({ loadOrCreateIdentity } = await import("./identity"));
});

afterAll(() => {
  mock.module("@tauri-apps/api/core", () => tauriCore);
  for (const name of STUBBED) {
    const original = originals.get(name);
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

describe("device identity", () => {
  it("keeps the identity a native app saved to web storage", async () => {
    const first = await loadOrCreateIdentity("Beacon Device");
    expect(store.size).toBe(1);

    const again = await loadOrCreateIdentity("Beacon Device");
    expect(again.deviceId).toBe(first.deviceId);
    expect(again.publicKey).toBe(first.publicKey);
  });
});
