/** Where a `chat_chunk` frame from the gateway belongs */
type ChunkRoute =
  /** Part of the reply streaming now, with the reply so far */
  | { kind: "reply"; streaming: string }
  /** A result the gateway delivered on its own (a scheduled run) */
  | { kind: "pushed"; content: string }
  /** Nothing to show */
  | { kind: "empty" };

/**
 * Route a `chat_chunk`. While a reply streams, a chunk is part of it. With no
 * reply streaming, a chunk is a result the gateway delivered on its own, such
 * as a scheduled run's, and is a message of its own: kept apart, it can never
 * end up prepended to the next reply
 */
const routeChatChunk = (
  streaming: string,
  content: string | undefined,
  replyStreaming: boolean,
): ChunkRoute => {
  if (!content) {
    return replyStreaming ? { kind: "reply", streaming } : { kind: "empty" };
  }
  if (!replyStreaming) return { kind: "pushed", content };
  return { kind: "reply", streaming: streaming + content };
};

export default routeChatChunk;
