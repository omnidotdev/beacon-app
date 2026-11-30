import { describe, expect, it } from "bun:test";
import getChatErrorKind, {
  canRetryChatError,
  EMPTY_REPLY_MESSAGE,
} from "./chatErrorCode";

describe("getChatErrorKind", () => {
  it("maps the gateway out-of-credits code", () => {
    expect(getChatErrorKind("out_of_credits")).toBe("out_of_credits");
  });

  it("maps the gateway paid-access code apart from out of credits", () => {
    expect(getChatErrorKind("payment_required")).toBe("payment_required");
  });

  it("maps the gateway sign-in-again code", () => {
    expect(getChatErrorKind("reauth_required")).toBe("reauth_required");
  });

  it("maps the gateway unavailable code", () => {
    expect(getChatErrorKind("ai_unavailable")).toBe("ai_unavailable");
  });

  it("maps the gateway conversation cap code", () => {
    expect(getChatErrorKind("conversations_limit")).toBe("conversations_limit");
  });

  it("treats any other or missing code as a generic error", () => {
    expect(getChatErrorKind("agent_error")).toBe("other");
    expect(getChatErrorKind("provision_failed")).toBe("other");
    expect(getChatErrorKind(undefined)).toBe("other");
  });
});

describe("canRetryChatError", () => {
  it("offers a retry for a reply that failed or came back empty", () => {
    expect(canRetryChatError("answer_failed")).toBe(true);
    expect(canRetryChatError("agent_error")).toBe(true);
    expect(canRetryChatError("internal_error")).toBe(true);
    expect(canRetryChatError(undefined)).toBe(true);
  });

  it("leaves billing notices to their own next step", () => {
    for (const code of [
      "out_of_credits",
      "payment_required",
      "reauth_required",
      "ai_unavailable",
      "conversations_limit",
    ]) {
      expect(canRetryChatError(code)).toBe(false);
    }
  });
});

describe("EMPTY_REPLY_MESSAGE", () => {
  it("is plain words with no internals", () => {
    expect(EMPTY_REPLY_MESSAGE).toBe(
      "Beacon couldn't finish that reply. Please try again.",
    );
    expect(EMPTY_REPLY_MESSAGE).not.toMatch(/model|stream|gateway|error/i);
  });
});
