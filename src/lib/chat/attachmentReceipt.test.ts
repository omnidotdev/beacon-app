import { describe, expect, test } from "bun:test";

import { signAttachmentReceipt } from "./attachmentReceipt";

/** A 1x1 PNG */
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("signAttachmentReceipt", () => {
  test("signs the user, an expiry ten minutes out, and each image's hash", async () => {
    // The gateway's tests verify this exact receipt (src/attachments/chat.rs)
    expect(
      await signAttachmentReceipt(
        "test-secret",
        "user-1",
        [{ data: PNG }],
        1_800_000_000,
      ),
    ).toBe(
      "v1.1800000600.8234153be725be743a959ce04ab3bd2b0a50de15ea26c079d4f8a63d3dab80a7",
    );
  });

  test("changes with the user or the images", async () => {
    const base = await signAttachmentReceipt("s", "user-1", [{ data: PNG }], 1);

    expect(
      await signAttachmentReceipt("s", "user-2", [{ data: PNG }], 1),
    ).not.toBe(base);
    expect(await signAttachmentReceipt("s", "user-1", [], 1)).not.toBe(base);
  });
});
