import type { Conversation, SavedChat, SavedMessage } from "@/lib/api/types";

/** Longest title taken from a conversation's first message */
const TITLE_LENGTH = 50;

/** A saved chat's title, the way the app titles a new one */
export const savedChatTitle = (firstMessage: string | null): string => {
  const text = firstMessage?.replace(/\s+/g, " ").trim();
  if (!text) return "Untitled conversation";
  return text.length > TITLE_LENGTH
    ? `${text.slice(0, TITLE_LENGTH)}...`
    : text;
};

/**
 * The conversations to list: this device's, and the ones the gateway keeps
 * that this device does not, newest first
 * @param local - This device's, for the current persona
 * @param localIds - Every conversation on this device, so one held with
 * another persona stays listed under that persona only
 * @param saved - The gateway's
 */
export const listConversations = (
  local: Conversation[],
  localIds: Iterable<string>,
  saved: SavedChat[],
): Conversation[] => {
  const here = new Set(localIds);
  return [
    ...local,
    ...saved
      .filter(({ id }) => !here.has(id))
      .map((chat) => ({
        id: chat.id,
        title: savedChatTitle(chat.firstMessage),
        lastMessage: null,
        updatedAt: chat.updatedAt,
      })),
  ].sort((a, b) => b.updatedAt - a.updatedAt);
};

/** What tells whether this device already has a saved message */
interface KeptMessage {
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  isError?: boolean;
  gatewayId?: string;
}

/**
 * The saved messages this device is missing: those after the last reply both
 * keep, or all of them when this device keeps no reply. With replies here but
 * none in common, which came first is unknown, so nothing is added rather
 * than showing messages twice. Times only ever move forward from the last
 * message here, so another clock never puts a new message above an old one
 * @param kept - This device's messages, oldest first
 * @param saved - The gateway's, oldest first
 */
export const newSavedMessages = (
  kept: KeptMessage[],
  saved: SavedMessage[],
): SavedMessage[] => {
  const replies = kept.filter((m) => m.role === "assistant" && !m.isError);
  const ids = new Set(replies.map((m) => m.gatewayId).filter(Boolean));
  // Replies kept before the app stored the gateway's ids have only their text
  const texts = new Set(
    replies.filter((m) => !m.gatewayId).map((m) => m.content.trim()),
  );
  const last = saved.reduce(
    (found, m, index) =>
      m.role === "assistant" && (ids.has(m.id) || texts.has(m.content.trim()))
        ? index
        : found,
    -1,
  );
  if (last === -1 && replies.length) return [];

  let after = kept[kept.length - 1]?.timestamp ?? 0;
  return saved.slice(last + 1).map((message) => {
    after = Math.max(message.timestamp, after + 1);
    return { ...message, timestamp: after };
  });
};
