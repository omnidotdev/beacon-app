import type { ChatMessage } from "@/lib/api";

/** The last exchange, when its message can be answered again */
interface AnswerAgain {
  content: string;
  /** The gateway's id for the reply to replace */
  replaces: string;
  /** The message and its reply, replaced by the new ones */
  messageIds: string[];
}

/**
 * The exchange a new answer would replace: the conversation's last message,
 * when it is a reply the gateway can name. A message sent with attachments is
 * left out, since those are checked and signed for one send
 * @param messages - The conversation, oldest first
 * @returns What to send again, or null when there is nothing to answer again
 */
const answerAgain = (messages: ChatMessage[]): AnswerAgain | null => {
  const [asked, reply] = messages.slice(-2);
  if (!reply?.gatewayId || reply.role !== "assistant" || reply.isError) {
    return null;
  }
  if (asked?.role !== "user" || asked.attachments?.length) return null;

  return {
    content: asked.content,
    replaces: reply.gatewayId,
    messageIds: [asked.id, reply.id],
  };
};

export default answerAgain;
