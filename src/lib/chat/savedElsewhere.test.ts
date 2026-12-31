import { expect, it } from "bun:test";
import getSavedElsewhere from "./savedElsewhere";

it("exports only what this device does not keep", async () => {
  const read: string[] = [];
  const result = await getSavedElsewhere(
    {
      getSavedChats: async () => [
        { id: "here", firstMessage: "Hi", updatedAt: 1 },
        { id: "away", firstMessage: "Plan a trip", updatedAt: 9 },
      ],
      getSavedMessages: async (id) => {
        read.push(id);
        return [
          { id: "m1", role: "user", content: "Plan a trip", timestamp: 5 },
        ];
      },
    },
    ["here"],
  );
  expect(read).toEqual(["away"]);
  expect(result.conversations).toEqual([
    { id: "away", title: "Plan a trip", createdAt: 5, updatedAt: 9 },
  ]);
  expect(result.messages[0]).toMatchObject({
    conversationId: "away",
    content: "Plan a trip",
  });
});

it("adds nothing when the gateway lists no chats", async () => {
  expect(await getSavedElsewhere({}, [])).toEqual({
    conversations: [],
    messages: [],
  });
});
