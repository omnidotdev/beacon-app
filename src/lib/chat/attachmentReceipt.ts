/** How long the gateway takes a receipt for, after it is signed */
const RECEIPT_TTL_SECONDS = 10 * 60;

/**
 * The receipt the gateway checks before an image reaches a model: an HMAC,
 * under the secret the app and the gateway share, of the signed-in user, an
 * expiry, and each screened image's SHA-256. The gateway verifies it against
 * the bytes it receives, so an image that skipped screening, or one swapped
 * after it, is refused
 */
export const signAttachmentReceipt = async (
  secret: string,
  userId: string,
  images: { data: string }[],
  now = Math.floor(Date.now() / 1000),
): Promise<string> => {
  // Loaded on use, so this module stays importable in the browser graph
  const { createHash, createHmac } = await import("node:crypto");
  const expires = now + RECEIPT_TTL_SECONDS;
  const message = [
    "beacon-attachments:v1",
    userId,
    String(expires),
    ...images.map((image) =>
      createHash("sha256")
        .update(Buffer.from(image.data, "base64"))
        .digest("hex"),
    ),
  ].join("\n");

  return `v1.${expires}.${createHmac("sha256", secret).update(message).digest("hex")}`;
};
