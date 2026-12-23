import * as localDb from "@/lib/db/conversations";

/** The local conversation storage a pushed result is saved to */
export interface PushedMessageStore {
  conversationExists(id: string): Promise<boolean>;
  createConversation(personaId: string, title: string): Promise<{ id: string }>;
  addMessage(
    conversationId: string,
    role: "assistant",
    content: string,
  ): Promise<unknown>;
}

const localStore: PushedMessageStore = {
  conversationExists: localDb.conversationExists,
  createConversation: localDb.createConversation,
  addMessage: localDb.addMessage,
};

/** Longest title taken from a pushed result */
const TITLE_LENGTH = 60;

/** A conversation title from a pushed result: its first line, shortened */
export const titleFromPush = (content: string): string => {
  const line =
    content
      .split("\n")
      .map((part) => part.replace(/\s+/g, " ").trim())
      .find(Boolean) ?? "";
  if (!line) return "Scheduled result";
  return line.length > TITLE_LENGTH
    ? `${line.slice(0, TITLE_LENGTH - 3).trimEnd()}...`
    : line;
};

/**
 * Save a result the gateway delivered on its own (a scheduled run's) as its
 * own message. It goes to the conversation whose connection it arrived on,
 * the chat last opened; with none, or one deleted since, it starts a new
 * conversation titled from the result. Returns the conversation saved to
 */
const savePushedMessage = async (
  content: string,
  conversationId: string | null,
  personaId: string,
  store: PushedMessageStore = localStore,
): Promise<string> => {
  let target =
    conversationId && (await store.conversationExists(conversationId))
      ? conversationId
      : null;
  if (!target) {
    target = (await store.createConversation(personaId, titleFromPush(content)))
      .id;
  }
  await store.addMessage(target, "assistant", content);
  return target;
};

export default savePushedMessage;
