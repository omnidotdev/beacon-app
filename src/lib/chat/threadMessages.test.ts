import { describe, expect, test } from "bun:test";

import type { ToolCallState } from "@/hooks/useChat";
import type { ChatMessage } from "@/lib/api";
import { toolCallRows, toThreadMessages } from "./threadMessages";

const runner = { label: "Orin", icon: "mark" };

const message = (
  id: string,
  role: ChatMessage["role"],
  content: string,
  extra: Partial<ChatMessage> = {},
): ChatMessage => ({ id, role, content, timestamp: new Date(0), ...extra });

const tools = (...calls: ToolCallState[]) =>
  new Map(calls.map((call) => [call.toolId, call]));

describe("toolCallRows", () => {
  test("shows a summarized value without repeating the tool id", () => {
    expect(toolCallRows("web_search", "web_search: microcap gem")).toEqual({
      detail: "microcap gem",
    });
  });

  test("turns whole JSON arguments into one row each", () => {
    expect(
      toolCallRows("remember", '{"key":"city","value":"Lisbon","ttl":30}'),
    ).toEqual({
      args: [
        { name: "key", value: "city" },
        { name: "value", value: "Lisbon" },
        { name: "ttl", value: "30" },
      ],
    });
  });

  test("shows cut-off JSON as it came", () => {
    const cut = '{"title":"Weekly plan","items":["Mon","Tu';
    expect(toolCallRows("make_plan", cut)).toEqual({ detail: cut });
  });

  test("shows no rows before the call reports its input", () => {
    expect(toolCallRows("web_search")).toEqual({});
    expect(toolCallRows("web_search", "  ")).toEqual({});
    expect(toolCallRows("noop", "{}")).toEqual({});
  });

  test("shows a JSON array as one row", () => {
    expect(toolCallRows("tag", '["a","b"]')).toEqual({ detail: '["a","b"]' });
  });
});

describe("toThreadMessages", () => {
  test("attaches live tool calls to the latest assistant message as cards", () => {
    const thread = toThreadMessages(
      [
        message("u1", "user", "Find flights"),
        message("a1", "assistant", "Looking now"),
      ],
      tools(
        {
          toolId: "t1",
          name: "web_search",
          status: "done",
          invocation: "web_search: flights to Lisbon",
        },
        { toolId: "t2", name: "read_file", status: "pending" },
      ),
      runner,
    );

    expect(thread.map((m) => m.id)).toEqual(["u1", "a1"]);
    expect(thread[1]?.parts).toEqual([
      { type: "text", text: "Looking now" },
      {
        type: "tool-call",
        name: "web_search",
        status: "done",
        label: "Orin",
        icon: "mark",
        detail: "flights to Lisbon",
      },
      {
        type: "tool-call",
        name: "read_file",
        status: "pending",
        label: "Orin",
        icon: "mark",
      },
    ]);
  });

  test("keeps an empty streaming reply while its tools run", () => {
    const thread = toThreadMessages(
      [message("u1", "user", "Hi"), message("a1", "assistant", "")],
      tools({ toolId: "t1", name: "web_search", status: "pending" }),
      runner,
    );

    expect(thread[1]?.parts.map((part) => part.type)).toEqual(["tool-call"]);
  });

  test("drops an empty streaming reply with no tools", () => {
    const thread = toThreadMessages(
      [message("u1", "user", "Hi"), message("a1", "assistant", "")],
      new Map(),
      runner,
    );

    expect(thread.map((m) => m.id)).toEqual(["u1"]);
  });

  test("shows attachments above the text they were sent with", () => {
    const thread = toThreadMessages(
      [
        message("u1", "user", "What is this?", {
          attachments: [
            {
              id: "x1",
              kind: "image",
              name: "photo.png",
              src: "data:image/png;base64,AA",
            },
            { id: "x2", kind: "file", name: "notes.md", detail: "Markdown" },
          ],
        }),
      ],
      undefined,
      runner,
    );

    expect(thread[0]?.parts).toEqual([
      { type: "image", src: "data:image/png;base64,AA", name: "photo.png" },
      { type: "file", name: "notes.md", detail: "Markdown" },
      { type: "text", text: "What is this?" },
    ]);
  });
});
