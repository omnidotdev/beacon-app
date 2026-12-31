import { describe, expect, it } from "bun:test";
import type { SavedMessage } from "@/lib/api/types";
import {
  listConversations,
  newSavedMessages,
  savedChatTitle,
} from "./savedChats";

const saved: SavedMessage[] = [
  { id: "s1", role: "user", content: "Hi", timestamp: 100 },
  { id: "s2", role: "assistant", content: "Hello", timestamp: 101 },
  { id: "s3", role: "user", content: "More", timestamp: 200 },
  { id: "s4", role: "assistant", content: "Sure", timestamp: 201 },
];
const asked = { role: "user" as const, content: "Hi", timestamp: 90 };
const reply = { role: "assistant" as const, content: "Hello", timestamp: 150 };

const ids = (messages: SavedMessage[]) => messages.map(({ id }) => id);

describe("newSavedMessages", () => {
  it("takes all of a conversation held on another device", () => {
    expect(newSavedMessages([], saved)).toEqual(saved);
  });

  it("takes only the turns added elsewhere", () => {
    const kept = [asked, { ...reply, gatewayId: "s2" }];
    expect(ids(newSavedMessages(kept, saved))).toEqual(["s3", "s4"]);
  });

  it("adds nothing when this device is up to date", () => {
    const kept = [
      asked,
      { ...reply, gatewayId: "s2" },
      { ...reply, content: "Sure", gatewayId: "s4" },
    ];
    expect(newSavedMessages(kept, saved)).toEqual([]);
  });

  it("knows a reply kept before gateway ids by its text", () => {
    expect(ids(newSavedMessages([asked, reply], saved))).toEqual(["s3", "s4"]);
  });

  it("adds nothing when no reply is in common", () => {
    const kept = [asked, { ...reply, content: "Other", gatewayId: "x" }];
    expect(newSavedMessages(kept, saved)).toEqual([]);
  });

  it("does not count a failed reply as one the gateway has", () => {
    const kept = [asked, { ...reply, content: "Failed", isError: true }];
    expect(ids(newSavedMessages(kept, saved))).toEqual(ids(saved));
  });

  it("keeps new messages below the ones here when clocks differ", () => {
    const kept = [asked, { ...reply, gatewayId: "s2", timestamp: 5000 }];
    expect(newSavedMessages(kept, saved).map((m) => m.timestamp)).toEqual([
      5001, 5002,
    ]);
  });
});

describe("listConversations", () => {
  const local = [
    { id: "a", title: "Renamed", lastMessage: "Hello", updatedAt: 300 },
  ];

  it("adds the ones only the gateway keeps, newest first", () => {
    const list = listConversations(
      local,
      ["a", "b"],
      [
        { id: "c", firstMessage: "Plan a trip", updatedAt: 400 },
        { id: "a", firstMessage: "Hi", updatedAt: 350 },
        // With another persona on this device
        { id: "b", firstMessage: "Hey", updatedAt: 320 },
        { id: "d", firstMessage: null, updatedAt: 200 },
      ],
    );
    expect(list.map(({ id, title }) => [id, title])).toEqual([
      ["c", "Plan a trip"],
      ["a", "Renamed"],
      ["d", "Untitled conversation"],
    ]);
  });
});

describe("savedChatTitle", () => {
  it("shortens a long first message to one line", () => {
    expect(savedChatTitle("Line one\nline two")).toBe("Line one line two");
    expect(savedChatTitle("x".repeat(60))).toBe(`${"x".repeat(50)}...`);
    expect(savedChatTitle("  ")).toBe("Untitled conversation");
  });
});
