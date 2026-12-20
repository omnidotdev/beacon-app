import {
  contentCheckMessage,
  SCREENING_UNAVAILABLE,
} from "@omnidotdev/providers/content-check";

/** Why a message's attachments were not sent, with the code that came back */
interface AttachmentRefusal {
  ok: false;
  code: string;
  error: string;
}

/**
 * Attachments are checked before anything is sent, so a refused or unchecked
 * attachment never costs anything: the composer's notice says so
 */
export const NOTHING_CHARGED_ON_REFUSAL = true;

/**
 * Attached images refused because the gateway can't trust them yet (no shared
 * receipt secret). It reads as an unavailable check in the shared wording
 * (`@omnidotdev/providers/content-check`), never as a refusal of the image
 */
export const RECEIPT_UNAVAILABLE: AttachmentRefusal = {
  ok: false,
  code: SCREENING_UNAVAILABLE,
  error: contentCheckMessage(SCREENING_UNAVAILABLE, {
    kind: "attached-image",
    nothingCharged: NOTHING_CHARGED_ON_REFUSAL,
  }),
};

/**
 * A refusal as the composer takes it: the message and its code, so a content
 * check outcome shows the shared notice (with the support link on a refusal)
 * rather than a plain line
 */
export const toSendFailure = ({
  code,
  error,
}: AttachmentRefusal): AttachmentRefusal => ({ ok: false, code, error });
