import type { ApiClient } from "@/lib/api/types";
import * as localDb from "@/lib/db/conversations";
import { savedChatTitle } from "./savedChats";

/** Bring what the gateway keeps of a conversation onto this device */
const bringSavedChat = async (
  api: Pick<ApiClient, "getSavedMessages">,
  conversationId: string,
  personaId: string,
): Promise<void> => {
  const messages = (await api.getSavedMessages?.(conversationId)) ?? [];
  const first = messages.find(({ role }) => role === "user");
  await localDb.mergeSavedChat(
    {
      id: conversationId,
      title: savedChatTitle(first?.content ?? null),
      personaId,
    },
    messages,
  );
};

export default bringSavedChat;
