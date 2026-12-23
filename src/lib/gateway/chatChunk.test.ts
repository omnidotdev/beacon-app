import { describe, expect, it } from "bun:test";
import routeChatChunk from "./chatChunk";

describe("routeChatChunk", () => {
  it("adds a chunk to the reply streaming now", () => {
    expect(routeChatChunk("Hello", " there", true)).toEqual({
      kind: "reply",
      streaming: "Hello there",
    });
  });

  it("keeps a result delivered with no reply streaming as its own message", () => {
    expect(routeChatChunk("", "Your daily summary is ready", false)).toEqual({
      kind: "pushed",
      content: "Your daily summary is ready",
    });
  });

  it("never carries a delivered result into the next reply", () => {
    const pushed = routeChatChunk("", "Your daily summary is ready", false);
    expect(pushed.kind).toBe("pushed");

    // The next reply starts from nothing, not from the delivered result
    expect(routeChatChunk("", "Hi", true)).toEqual({
      kind: "reply",
      streaming: "Hi",
    });
  });

  it("shows nothing for an empty chunk with no reply streaming", () => {
    expect(routeChatChunk("", "", false)).toEqual({ kind: "empty" });
    expect(routeChatChunk("", undefined, false)).toEqual({ kind: "empty" });
  });

  it("keeps the reply as it is for an empty chunk", () => {
    expect(routeChatChunk("Hello", "", true)).toEqual({
      kind: "reply",
      streaming: "Hello",
    });
  });
});
