import { describe, expect, it } from "bun:test";
import getChatErrorKind from "./chatErrorCode";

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
