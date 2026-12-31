// Conversation and message operations for local IndexedDB storage

import type {
  Conversation,
  Message,
  MessageAttachment,
  SavedMessage,
} from "../api/types";
import { newSavedMessages } from "../chat/savedChats";
import {
  db,
  generateId,
  type LocalAttachment,
  type LocalConversation,
  type LocalMessage,
  type PendingTurn,
} from "./index";

// Convert local format to API format
function toApiConversation(local: LocalConversation): Conversation {
  return {
    id: local.id,
    title: local.title,
    lastMessage: null, // Populated separately if needed
    updatedAt: local.updatedAt,
  };
}

function toApiMessage(
  local: LocalMessage,
  attachments: LocalAttachment[] = [],
): Message {
  return {
    id: local.id,
    role: local.role,
    content: local.content,
    timestamp: local.timestamp,
    isError: local.isError,
    gatewayId: local.gatewayId,
    ...(attachments.length
      ? { attachments: attachments.map(toMessageAttachment) }
      : {}),
  };
}

function toMessageAttachment(local: LocalAttachment): MessageAttachment {
  return {
    id: local.id,
    kind: local.kind,
    name: local.name,
    ...(local.kind === "image" && local.data
      ? { src: `data:${local.mediaType};base64,${local.data}` }
      : {}),
    ...(local.detail ? { detail: local.detail } : {}),
  };
}

/** An attachment to keep with a message, before it has ids */
export type NewAttachment = Omit<
  LocalAttachment,
  "id" | "messageId" | "conversationId"
>;

// Conversation operations
export async function getConversations(
  personaId: string,
): Promise<Conversation[]> {
  const conversations = await db.conversations
    .where("personaId")
    .equals(personaId)
    .reverse()
    .sortBy("updatedAt");

  // Get last message for each conversation
  const results: Conversation[] = [];
  for (const conv of conversations) {
    const lastMessage = await db.messages
      .where("conversationId")
      .equals(conv.id)
      .reverse()
      .sortBy("timestamp")
      .then((msgs) => msgs[0]?.content ?? null);

    results.push({
      ...toApiConversation(conv),
      lastMessage,
    });
  }

  return results;
}

export async function createConversation(
  personaId: string,
  title?: string,
): Promise<Conversation> {
  const now = Date.now();
  const conversation: LocalConversation = {
    id: generateId(),
    title: title ?? "New conversation",
    personaId,
    createdAt: now,
    updatedAt: now,
  };

  await db.conversations.add(conversation);

  return {
    id: conversation.id,
    title: conversation.title,
    lastMessage: null,
    updatedAt: conversation.updatedAt,
  };
}

/**
 * Keep a conversation under an id it already has, unless it is kept: one held
 * on another device whose messages are gone still takes new ones
 */
export async function ensureConversation(
  id: string,
  personaId: string,
  title: string,
): Promise<void> {
  await db.transaction("rw", [db.conversations], async () => {
    if (await db.conversations.get(id)) return;
    const now = Date.now();
    await db.conversations.add({
      id,
      title,
      personaId,
      createdAt: now,
      updatedAt: now,
    });
  });
}

/** The ids of every conversation kept locally, whichever persona it is with */
export async function getConversationIds(): Promise<string[]> {
  return db.conversations.toCollection().primaryKeys();
}

/** Whether a conversation is kept locally */
export async function conversationExists(id: string): Promise<boolean> {
  return (await db.conversations.get(id)) !== undefined;
}

export async function updateConversationTitle(
  id: string,
  title: string,
): Promise<void> {
  await db.conversations.update(id, {
    title,
    updatedAt: Date.now(),
  });
}

/** Delete a conversation with its messages and everything sent with them */
export async function deleteConversation(id: string): Promise<void> {
  await db.transaction(
    "rw",
    [db.conversations, db.messages, db.attachments],
    async () => {
      await db.attachments.where("conversationId").equals(id).delete();
      await db.messages.where("conversationId").equals(id).delete();
      await db.conversations.delete(id);
    },
  );
}

// Message operations
export async function getMessages(conversationId: string): Promise<Message[]> {
  const [messages, attachments] = await Promise.all([
    db.messages
      .where("conversationId")
      .equals(conversationId)
      .sortBy("timestamp"),
    db.attachments.where("conversationId").equals(conversationId).toArray(),
  ]);
  const byMessage = new Map<string, LocalAttachment[]>();

  for (const attachment of attachments) {
    byMessage.set(attachment.messageId, [
      ...(byMessage.get(attachment.messageId) ?? []),
      attachment,
    ]);
  }

  return messages.map((message) =>
    toApiMessage(message, byMessage.get(message.id)),
  );
}

export async function addMessage(
  conversationId: string,
  role: "user" | "assistant" | "system",
  content: string,
  options?: { isError?: boolean; attachments?: NewAttachment[] },
): Promise<Message> {
  const now = Date.now();
  const message: LocalMessage = {
    id: generateId(),
    conversationId,
    role,
    content,
    timestamp: now,
    isError: options?.isError,
  };

  // Attachments are kept with the message they were sent with, in the same
  // write, so a message never shows without them
  const attachments: LocalAttachment[] = (options?.attachments ?? []).map(
    (attachment) => ({
      ...attachment,
      id: generateId(),
      messageId: message.id,
      conversationId,
    }),
  );

  await db.transaction(
    "rw",
    [db.conversations, db.messages, db.attachments],
    async () => {
      await db.messages.add(message);
      if (attachments.length) await db.attachments.bulkAdd(attachments);
      // Update conversation timestamp
      await db.conversations.update(conversationId, { updatedAt: now });
    },
  );

  // Auto-title conversation based on first user message
  const conv = await db.conversations.get(conversationId);
  if (
    conv?.title.startsWith("New conversation") &&
    role === "user" &&
    content.trim()
  ) {
    const title = content.slice(0, 50) + (content.length > 50 ? "..." : "");
    await db.conversations.update(conversationId, { title });
  }

  return toApiMessage(message, attachments);
}

/** Note that a conversation waits for the reply to a message */
export async function setPendingTurn(
  conversationId: string,
  pendingTurn: PendingTurn,
): Promise<void> {
  await db.conversations.update(conversationId, { pendingTurn });
}

/** The reply a conversation waits for, with the message it answers */
export async function getPendingTurn(
  conversationId: string,
): Promise<{ turn: PendingTurn; message: Message } | null> {
  const turn = (await db.conversations.get(conversationId))?.pendingTurn;
  if (!turn) return null;
  const messages = await getMessages(conversationId);
  const message = messages.find(({ id }) => id === turn.messageId);
  return message ? { turn, message } : null;
}

/**
 * Save the reply a conversation waits for, or its failure. Every tab and view
 * watching a reply calls this, and only the first saves it
 * @returns The saved message, or null when the conversation was not waiting
 * for this reply (already saved, or the conversation was deleted)
 */
export async function settleTurn(
  conversationId: string,
  turnId: string,
  reply: { content: string; isError?: boolean; gatewayId?: string },
): Promise<Message | null> {
  return db.transaction("rw", [db.conversations, db.messages], async () => {
    const conversation = await db.conversations.get(conversationId);
    if (conversation?.pendingTurn?.turnId !== turnId) return null;

    const now = Date.now();
    const message: LocalMessage = {
      id: generateId(),
      conversationId,
      role: "assistant",
      content: reply.content,
      timestamp: now,
      isError: reply.isError,
      gatewayId: reply.gatewayId,
    };
    await db.messages.add(message);
    await db.conversations.update(conversationId, {
      pendingTurn: undefined,
      updatedAt: now,
    });
    return toApiMessage(message);
  });
}

/**
 * Remove messages and what was kept with them, such as a failed reply and the
 * message it answered before that message is sent again
 * @param ids - Message ids to remove
 */
export async function deleteMessages(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await db.transaction("rw", [db.messages, db.attachments], async () => {
    await db.attachments.where("messageId").anyOf(ids).delete();
    await db.messages.bulkDelete(ids);
  });
}

/**
 * Add what the gateway keeps of a conversation and this device does not: all
 * of one held on another device, or the turns added there since. One that is
 * waiting for a reply is left alone, since the reply brings itself
 */
export async function mergeSavedChat(
  chat: { id: string; title: string; personaId: string },
  saved: SavedMessage[],
): Promise<void> {
  if (!saved.length) return;
  await db.transaction("rw", [db.conversations, db.messages], async () => {
    const kept = await db.conversations.get(chat.id);
    if (kept?.pendingTurn) return;

    const messages = await db.messages
      .where("conversationId")
      .equals(chat.id)
      .sortBy("timestamp");
    const added = newSavedMessages(messages, saved);
    if (!added.length) return;

    await db.messages.bulkAdd(
      added.map(({ id, timestamp, role, content }) => ({
        id: generateId(),
        conversationId: chat.id,
        role,
        content,
        timestamp,
        ...(role === "assistant" ? { gatewayId: id } : {}),
      })),
    );
    const updatedAt = added[added.length - 1]?.timestamp ?? Date.now();
    if (kept) {
      await db.conversations.update(chat.id, { updatedAt });
    } else {
      await db.conversations.add({
        ...chat,
        createdAt: added[0]?.timestamp ?? updatedAt,
        updatedAt,
      });
    }
  });
}

export async function getMessageCount(conversationId: string): Promise<number> {
  return db.messages.where("conversationId").equals(conversationId).count();
}

export async function clearAllData(): Promise<void> {
  await db.transaction(
    "rw",
    [db.conversations, db.messages, db.attachments],
    async () => {
      await db.conversations.clear();
      await db.messages.clear();
      await db.attachments.clear();
    },
  );
}
