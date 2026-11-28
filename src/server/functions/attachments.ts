import { prepareAttachments } from "@omnidotdev/providers/attachments";
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type { OutgoingAttachments } from "@/lib/api/types";
import { getAuth } from "@/lib/auth/getAuth";
import { signAttachmentReceipt } from "@/lib/chat/attachmentReceipt";

/** What the browser sends: images and files, as base64 */
interface AttachmentsInput {
  images?: unknown;
  files?: unknown;
}

type PreparedChatAttachments =
  | { ok: true; attachments: OutgoingAttachments }
  | { ok: false; code: string; error: string };

/**
 * Reading a PDF's text can take around 200 MB for a dense 30-page file, so
 * PDFs are read one at a time per server: two at once would not fit the
 * app's memory alongside everything else
 */
let pdfQueue: Promise<unknown> = Promise.resolve();

const oneAtATime = <T>(task: () => Promise<T>): Promise<T> => {
  const run = pdfQueue.then(task, task);
  pdfQueue = run.catch(() => undefined);
  return run;
};

const carriesPdf = (files: unknown): boolean =>
  Array.isArray(files) &&
  files.some(
    (file) =>
      (file as { mediaType?: unknown } | null)?.mediaType === "application/pdf",
  );

const UNAVAILABLE = {
  ok: false,
  code: "image_check_unavailable",
  error:
    "Attached images can't be checked right now. Try again in a moment, or send without them.",
} as const;

/**
 * Check a message's attachments before it is sent, with the checks every
 * Omni chat product shares (`@omnidotdev/providers/attachments`): each file
 * by its bytes and the limits, images screened through See Less (refused on
 * anything but an explicit allow, or when it can't be reached) with their
 * metadata removed, and each file's text read. Signed-in users only. Nothing
 * is stored here; the browser keeps what comes back with the conversation
 */
export const prepareChatAttachments = createServerFn({ method: "POST" })
  .inputValidator((input: AttachmentsInput) => ({
    images: input?.images,
    files: input?.files,
  }))
  .handler(async ({ data }): Promise<PreparedChatAttachments> => {
    const auth = await getAuth(getRequest());
    // The gateway knows the user by their identity provider id
    const userId = auth?.user.identityProviderId;

    if (!auth || !userId) {
      return {
        ok: false,
        code: "unauthorized",
        error: "Sign in to attach files.",
      };
    }

    const production = process.env.NODE_ENV === "production";
    const prepare = () =>
      prepareAttachments(data, {
        seeLess: {
          url: process.env.SEE_LESS_URL,
          apiKey: process.env.SEE_LESS_API_KEY,
        },
        production,
        productName: "Beacon",
        context: `user=${userId}`,
      });
    const prepared = await (carriesPdf(data.files)
      ? oneAtATime(prepare)
      : prepare());

    if (!prepared.ok) {
      return { ok: false, code: prepared.code, error: prepared.error };
    }

    const secret = process.env.BEACON_ATTACHMENT_SECRET;
    let receipt: string | undefined;

    if (prepared.images.length) {
      if (secret) {
        receipt = await signAttachmentReceipt(secret, userId, prepared.images);
      } else if (production) {
        // Without the shared secret the gateway refuses images, so say so now
        console.error(
          "[attachments] BEACON_ATTACHMENT_SECRET not set in production; refusing attached images",
        );
        return UNAVAILABLE;
      }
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
        ...(receipt ? { receipt } : {}),
      },
    };
  });
