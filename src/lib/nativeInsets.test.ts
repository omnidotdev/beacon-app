import { beforeEach, describe, expect, it } from "bun:test";

import {
  NATIVE_INSETS_EVENT,
  persistNativeInsets,
  restoreNativeInsets,
  syncNativeInsets,
} from "./nativeInsets";

/** Minimal <html> stand-in: inline custom properties only */
const createRoot = () => {
  const props = new Map<string, string>();

  return {
    style: {
      getPropertyValue: (name: string) => props.get(name) ?? "",
      setProperty: (name: string, value: string | null) => {
        props.set(name, value ?? "");
      },
    },
    /** A page reload drops every inline style */
    reload: () => props.clear(),
  };
};

const createStorage = () => {
  const items = new Map<string, string>();

  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
    },
  };
};

let root: ReturnType<typeof createRoot>;
let storage: ReturnType<typeof createStorage>;
let events: EventTarget;

/** What the patched Android MainActivity runs on each insets change */
const shellMeasures = (top: string, bottom: string) => {
  root.style.setProperty("--safe-top", top);
  root.style.setProperty("--safe-bottom", bottom);
  events.dispatchEvent(new Event(NATIVE_INSETS_EVENT));
};

beforeEach(() => {
  root = createRoot();
  storage = createStorage();
  events = new EventTarget();
});

describe("native insets", () => {
  it("restores the shell's measurement after a reload", () => {
    const stop = syncNativeInsets(root, events, storage);
    shellMeasures("24px", "48px");
    stop();

    root.reload();
    restoreNativeInsets(root, storage);

    expect(root.style.getPropertyValue("--safe-top")).toBe("24px");
    expect(root.style.getPropertyValue("--safe-bottom")).toBe("48px");
  });

  it("never overrides a value the shell already set on this page", () => {
    shellMeasures("24px", "48px");
    persistNativeInsets(root, storage);
    root.reload();
    shellMeasures("30px", "16px");

    restoreNativeInsets(root, storage);

    expect(root.style.getPropertyValue("--safe-top")).toBe("30px");
  });

  it("ignores stored values that are not pixel lengths", () => {
    storage.setItem(
      "native-insets",
      JSON.stringify({ "--safe-top": "calc(9999px)", "--safe-bottom": 4 }),
    );

    restoreNativeInsets(root, storage);

    expect(root.style.getPropertyValue("--safe-top")).toBe("");
    expect(root.style.getPropertyValue("--safe-bottom")).toBe("");
  });

  it("does nothing before the shell has measured", () => {
    syncNativeInsets(root, events, storage)();

    expect(storage.getItem("native-insets")).toBeNull();
    expect(root.style.getPropertyValue("--safe-top")).toBe("");
  });

  it("stops saving once cleaned up", () => {
    syncNativeInsets(root, events, storage)();
    shellMeasures("24px", "48px");

    expect(storage.getItem("native-insets")).toBeNull();
  });
});
