import type { OutgoingAttachments } from "@/lib/api/types";

/** What the composer attached, as base64 */
interface AttachmentsInput {
  images: { mediaType: string; data: string; name: string }[];
  files: { mediaType: string; data: string; name: string }[];
}

/** Attachments ready to send, or why they were refused */
export type PreparedAttachments =
  | { ok: true; attachments: OutgoingAttachments }
  | { ok: false; code: string; error: string };

/**
 * Prepare a message's attachments on this device, with the limits, metadata
 * removal and file reading every Omni chat shares. For the native app, which
 * has no server and sends them only to the user's own gateway: nothing leaves
 * their devices here, so images are not screened and carry no receipt (such a
 * gateway takes its operator's images as they are)
 */
const prepareLocalAttachments = async (
  input: AttachmentsInput,
): Promise<PreparedAttachments> => {
  // The shared code is written for a server, whose one global a WebView lacks
  // is Buffer. Loaded on the first attachment, so chats without one skip it
  if (typeof globalThis.Buffer === "undefined") {
    const { Buffer } = await import("buffer/");
    globalThis.Buffer = Buffer as unknown as typeof globalThis.Buffer;
  }
  const { prepareAttachments } = await import(
    "@omnidotdev/providers/attachments"
  );
  const prepared = await prepareAttachments(input, {
    seeLess: { url: undefined, apiKey: undefined },
    production: false,
    productName: "Beacon",
  });
  if (!prepared.ok) {
    return { ok: false, code: prepared.code, error: prepared.error };
  }

  return {
    ok: true,
    attachments: {
      images: prepared.images.map(({ mediaType, data, name }) => ({
        mediaType,
        data,
        ...(name ? { name } : {}),
      })),
      documents: prepared.documents,
    },
  };
};

export default prepareLocalAttachments;
