/** How the chat UI treats a gateway error */
export type ChatErrorKind =
  | "out_of_credits"
  | "payment_required"
  | "reauth_required"
  | "ai_unavailable"
  | "conversations_limit"
  | "other";

/** A gateway failure the chat UI surfaces as a dedicated notice */
export type BillingNoticeKind = Exclude<ChatErrorKind, "other">;

/**
 * Map a gateway WebSocket error code onto the chat UI state it drives.
 * `out_of_credits` is the Synapse gateway's 402 (the pooled AI credit
 * balance is empty); `payment_required` is its 402 for managed AI on an
 * account that has never paid (buy credits, upgrade, or bring a key);
 * `reauth_required` means the session names no personal workspace to bill,
 * so the user signs in again; `ai_unavailable` is a 503 or a failed key
 * provisioning; `conversations_limit` means a new conversation would go past
 * the plan's conversation cap
 * @param code - Error `code` from the gateway, if any
 * @returns The UI error kind
 */
const getChatErrorKind = (code: string | undefined): ChatErrorKind => {
  if (code === "out_of_credits") return "out_of_credits";
  if (code === "payment_required") return "payment_required";
  if (code === "reauth_required") return "reauth_required";
  if (code === "ai_unavailable") return "ai_unavailable";
  if (code === "conversations_limit") return "conversations_limit";

  return "other";
};

/**
 * Plain copy for a chat send that could not reach a self-hosted gateway. Such
 * a gateway takes no sign-in, so "sign in again" would send the person the
 * wrong way
 */
export const GATEWAY_UNREACHABLE_MESSAGE =
  "Can't reach your Beacon gateway. Make sure it's running, then try again.";

/** Plain copy for a reply cut off by a connection that did not come back */
export const CONNECTION_LOST_MESSAGE =
  "The connection was lost. Check your internet, then try again.";

/** Plain copy for a reply that came back with nothing in it */
export const EMPTY_REPLY_MESSAGE =
  "Beacon couldn't finish that reply. Please try again.";

/**
 * Whether a failed reply can be retried as it was sent. A billing notice
 * (out of credits, paid access, sign in again, unavailable, conversation cap)
 * carries its own next step instead; anything else, such as a reply that came
 * back empty or broke off, is offered a Retry
 * @param code - Error `code` from the gateway, if any
 * @returns Whether to offer a Retry
 */
export const canRetryChatError = (code: string | undefined): boolean =>
  getChatErrorKind(code) === "other";

export default getChatErrorKind;
