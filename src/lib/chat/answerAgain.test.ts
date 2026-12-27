import { describe, expect, it } from "bun:test";
import type { ChatMessage } from "@/lib/api";
import answerAgain from "./answerAgain";

const asked: ChatMessage = {
  id: "asked",
  role: "user",
  content: "Hi",
  timestamp: new Date(0),
};
const reply: ChatMessage = {
  id: "reply",
  role: "assistant",
  content: "Hello",
  timestamp: new Date(1),
  gatewayId: "g1",
};

describe("answerAgain", () => {
  it("replaces the last message and its reply", () => {
    const older = [
      { ...asked, id: "a0" },
      { ...reply, id: "r0", gatewayId: "g0" },
    ];
    expect(answerAgain([...older, asked, reply])).toEqual({
      content: "Hi",
      replaces: "g1",
      messageIds: ["asked", "reply"],
    });
  });

  it("offers nothing without a reply the gateway can name", () => {
    expect(answerAgain([])).toBeNull();
    expect(answerAgain([asked])).toBeNull();
    expect(answerAgain([reply])).toBeNull();
    expect(answerAgain([asked, { ...reply, gatewayId: undefined }])).toBeNull();
    expect(answerAgain([asked, { ...reply, isError: true }])).toBeNull();
    // A scheduled result delivered after a reply is not an answer
    expect(answerAgain([asked, reply, { ...reply, id: "r2" }])).toBeNull();
  });

  it("leaves out a message sent with attachments", () => {
    const attachments = [{ id: "f", kind: "file" as const, name: "a.pdf" }];
    expect(answerAgain([{ ...asked, attachments }, reply])).toBeNull();
  });
});
