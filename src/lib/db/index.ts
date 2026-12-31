// Local IndexedDB storage using Dexie
//
// Stores conversations and messages client-side for:
// - Offline access
// - Attachments, which stay on this device
//
// The gateway keeps each conversation's text history as well, which is how a
// signed-in user finds their chats on another device

import Dexie, { type EntityTable } from "dexie";

// Database schema types
export interface LocalConversation {
  id: string;
  title: string;
  personaId: string;
  createdAt: number;
  updatedAt: number;
  /** The reply this conversation is still waiting for, even across restarts */
  pendingTurn?: PendingTurn;
}

/** A sent message whose reply has not arrived */
export interface PendingTurn {
  turnId: string;
  /** The message being answered */
  messageId: string;
}

export interface LocalMessage {
  id: string;
  conversationId: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  isError?: boolean;
  /** The gateway's id for a reply */
  gatewayId?: string;
}

/**
 * Something sent with a message, kept with its conversation on this device
 * and deleted with it: an image as it went to the assistant (screened, its
 * metadata removed), or a file's name and the text read from it
 */
export interface LocalAttachment {
  id: string;
  messageId: string;
  conversationId: string;
  kind: "image" | "file";
  name: string;
  mediaType: string;
  /** An image's bytes, base64 */
  data?: string;
  /** A file's text, as the assistant read it */
  text?: string;
  /** A file's kind: PDF, text, Markdown, or CSV */
  detail?: string;
}

// Database class
class BeaconDatabase extends Dexie {
  conversations!: EntityTable<LocalConversation, "id">;
  messages!: EntityTable<LocalMessage, "id">;
  attachments!: EntityTable<LocalAttachment, "id">;

  constructor() {
    super("beacon");

    this.version(1).stores({
      conversations: "id, personaId, updatedAt",
      messages: "id, conversationId, timestamp",
    });

    // Attachments live with their conversation, so deleting it deletes them
    this.version(2).stores({
      conversations: "id, personaId, updatedAt",
      messages: "id, conversationId, timestamp",
      attachments: "id, messageId, conversationId",
    });
  }
}

// Singleton database instance
export const db = new BeaconDatabase();

// Helper to generate IDs
export function generateId(): string {
  return crypto.randomUUID();
}
