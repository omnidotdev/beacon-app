import { describe, expect, test } from "bun:test";

import type { SystemStatus } from "@/lib/api";
import { composerPlaceholder, modelLoadedFrom } from "./modelStatus";

const withModel: SystemStatus = {
  version: "0.1.0",
  persona_id: "orin",
  model: { id: "local/hypha/chat", provider: "local" },
  voice_available: false,
};

const withoutModel: SystemStatus = {
  version: "0.1.0",
  persona_id: "orin",
  voice_available: false,
};

describe("modelLoadedFrom", () => {
  test("is unknown while the status has not arrived or could not be fetched", () => {
    expect(modelLoadedFrom({ status: undefined })).toBeUndefined();
    expect(modelLoadedFrom({ status: null })).toBeUndefined();
    expect(
      modelLoadedFrom({ status: undefined, hasConfiguredProvider: false }),
    ).toBeUndefined();
  });

  test("is true when the gateway reports a model", () => {
    expect(modelLoadedFrom({ status: withModel })).toBe(true);
    expect(
      modelLoadedFrom({ status: withModel, hasConfiguredProvider: false }),
    ).toBe(true);
  });

  test("is true when a provider is configured, status or not", () => {
    expect(
      modelLoadedFrom({ status: undefined, hasConfiguredProvider: true }),
    ).toBe(true);
    expect(
      modelLoadedFrom({ status: withoutModel, hasConfiguredProvider: true }),
    ).toBe(true);
  });

  test("is false only when the gateway answered with no model and no provider", () => {
    expect(modelLoadedFrom({ status: withoutModel })).toBe(false);
    expect(
      modelLoadedFrom({ status: withoutModel, hasConfiguredProvider: false }),
    ).toBe(false);
  });
});

describe("composerPlaceholder", () => {
  test("says when it is still connecting", () => {
    expect(composerPlaceholder({ isConnected: false })).toBe("Connecting...");
  });

  test("invites a message when a model is loaded or unknown", () => {
    expect(composerPlaceholder({ isConnected: true, modelLoaded: true })).toBe(
      "Message...",
    );
    expect(composerPlaceholder({ isConnected: true })).toBe("Message...");
  });

  test("points to Settings only when no model is known to be loaded", () => {
    expect(composerPlaceholder({ isConnected: true, modelLoaded: false })).toBe(
      "Add an AI model in Settings to chat",
    );
  });

  test("keeps every placeholder short enough for one line on a phone", () => {
    for (const state of [
      { isConnected: false },
      { isConnected: true, modelLoaded: true },
      { isConnected: true, modelLoaded: false },
    ]) {
      expect(composerPlaceholder(state).length).toBeLessThanOrEqual(36);
    }
  });
});
