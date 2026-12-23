import { describe, expect, it } from "bun:test";
import savePushedMessage, {
  type PushedMessageStore,
  titleFromPush,
} from "./pushedMessage";

/** An in-memory conversation store, recording what was saved where */
const fakeStore = (existing: string[]) => {
  const conversations = new Map<string, { personaId: string; title: string }>(
    existing.map((id) => [id, { personaId: "orin", title: "Old chat" }]),
  );
  const messages: { conversationId: string; content: string }[] = [];
  const store: PushedMessageStore = {
    conversationExists: async (id) => conversations.has(id),
    createConversation: async (personaId, title) => {
      const id = `new-${conversations.size}`;
      conversations.set(id, { personaId, title });
      return { id };
    },
    addMessage: async (conversationId, _role, content) => {
      messages.push({ conversationId, content });
    },
  };
  return { store, conversations, messages };
};

describe("savePushedMessage", () => {
  it("saves to the conversation the result arrived on", async () => {
    const { store, conversations, messages } = fakeStore(["conv-1", "conv-2"]);

    const saved = await savePushedMessage(
      "Daily summary",
      "conv-2",
      "orin",
      store,
    );

    expect(saved).toBe("conv-2");
    expect(messages).toEqual([
      { conversationId: "conv-2", content: "Daily summary" },
    ]);
    expect(conversations.size).toBe(2);
  });

  it("starts a conversation titled from the result when none is connected", async () => {
    const { store, conversations, messages } = fakeStore(["conv-1"]);

    const saved = await savePushedMessage(
      "Your weekly report\nThree tasks are due",
      null,
      "orin",
      store,
    );

    expect(saved).not.toBe("conv-1");
    expect(conversations.get(saved)).toEqual({
      personaId: "orin",
      title: "Your weekly report",
    });
    expect(messages).toEqual([
      {
        conversationId: saved,
        content: "Your weekly report\nThree tasks are due",
      },
    ]);
  });

  it("starts a conversation when the one it arrived on was deleted", async () => {
    const { store, messages } = fakeStore([]);

    const saved = await savePushedMessage(
      "Daily summary",
      "conv-gone",
      "orin",
      store,
    );

    expect(saved).not.toBe("conv-gone");
    expect(messages).toEqual([
      { conversationId: saved, content: "Daily summary" },
    ]);
  });
});

describe("titleFromPush", () => {
  it("takes the first line that says something", () => {
    expect(titleFromPush("\n  Your   weekly report  \nMore")).toBe(
      "Your weekly report",
    );
  });

  it("shortens a long line", () => {
    const title = titleFromPush("a".repeat(100));
    expect(title.length).toBe(60);
    expect(title.endsWith("...")).toBe(true);
  });

  it("names an empty result plainly", () => {
    expect(titleFromPush("  \n ")).toBe("Scheduled result");
  });
});
