import type { ApiClient } from "@/lib/api/types";
import type { LocalConversation, LocalMessage } from "@/lib/db";
import { savedChatTitle } from "./savedChats";

/**
 * The gateway's conversations this device does not keep, with their messages,
 * for an export of every chat
 * @param localIds - Every conversation on this device
 */
const getSavedElsewhere = async (
  api: Pick<ApiClient, "getSavedChats" | "getSavedMessages">,
  localIds: Iterable<string>,
): Promise<{
  conversations: Omit<LocalConversation, "personaId">[];
  messages: LocalMessage[];
}> => {
  const here = new Set(localIds);
  const chats = ((await api.getSavedChats?.()) ?? []).filter(
    ({ id }) => !here.has(id),
  );
  const messages: LocalMessage[] = [];
  const conversations: Omit<LocalConversation, "personaId">[] = [];

  // One at a time, so a long history never trips the gateway's rate limit
  for (const chat of chats) {
    const saved = (await api.getSavedMessages?.(chat.id)) ?? [];
    messages.push(
      ...saved.map((message) => ({ ...message, conversationId: chat.id })),
    );
    conversations.push({
      id: chat.id,
      title: savedChatTitle(chat.firstMessage),
      createdAt: saved[0]?.timestamp ?? chat.updatedAt,
      updatedAt: chat.updatedAt,
    });
  }

  return { conversations, messages };
};

export default getSavedElsewhere;
