import { describe, expect, test } from "bun:test";

import { RECEIPT_UNAVAILABLE, toSendFailure } from "./attachmentRefusal";

describe("RECEIPT_UNAVAILABLE", () => {
  test("reads as an unavailable check, never as a refusal", () => {
    expect(RECEIPT_UNAVAILABLE).toEqual({
      ok: false,
      code: "screening_unavailable",
      error:
        "The attached images couldn't be checked right now. Try again in a moment, or send without them. Nothing was charged.",
    });
  });
});

describe("toSendFailure", () => {
  test("keeps a refusal's code so the composer shows the support link", () => {
    expect(
      toSendFailure({
        ok: false,
        code: "content_refused",
        error: "One of the attached images didn't pass Omni's content check.",
      }),
    ).toEqual({
      ok: false,
      code: "content_refused",
      error: "One of the attached images didn't pass Omni's content check.",
    });
  });

  test("keeps any other code as sent", () => {
    expect(
      toSendFailure({ ok: false, code: "pdf_too_long", error: "Too long." }),
    ).toEqual({ ok: false, code: "pdf_too_long", error: "Too long." });
  });
});
