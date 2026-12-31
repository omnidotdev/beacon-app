import type { ComposerAttachment } from "@omnidotdev/thornberry/attachment-composer";
import { useLiveQuery } from "dexie-react-hooks";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ChatMessage, Message, OutgoingAttachments } from "@/lib/api";
import answerAgain from "@/lib/chat/answerAgain";
import { toSendFailure } from "@/lib/chat/attachmentRefusal";
import prepareLocalAttachments, {
  type PreparedAttachments,
} from "@/lib/chat/prepareLocalAttachments";
import { savedChatTitle } from "@/lib/chat/savedChats";
import * as localDb from "@/lib/db/conversations";
import getChatErrorKind, {
  type BillingNoticeKind,
  canRetryChatError,
  EMPTY_REPLY_MESSAGE,
} from "@/lib/gateway/chatErrorCode";
import { NO_PERSONA_ID } from "@/lib/persona";
import { isNative } from "@/lib/platform";
import { prepareChatAttachments } from "@/server/functions/attachments";
import { useApi } from "./useApi";

export interface ToolCallState {
  toolId: string;
  name: string;
  status: "pending" | "done" | "error";
  invocation?: string;
  output?: string;
}

// Track the last persona ID we successfully synced with the gateway
// so we only call switchPersona once per persona, not on every message
let syncedPersonaId: string | null = null;

/** Mark a persona as synced with the gateway (call after a successful switch) */
export function markPersonaSynced(personaId: string) {
  syncedPersonaId = personaId;
}

/** A send whose reply failed, kept so it can be retried as it was sent */
interface FailedSend {
  conversationId: string;
  content: string;
  attached: ComposerAttachment[];
  /** The sent message and the failed reply, replaced when retried */
  messageIds: string[];
  /** Set when the gateway may still have the reply, so a retry finds it */
  turnId?: string;
  /** Set when the message was being answered again */
  replaces?: string;
}

/** Nothing to hear from a client that never says what its gateway can do */
const noFeatureChanges = () => () => {};

interface UseChatOptions {
  conversationId: string | null;
  personaId?: string;
  onError?: (error: string) => void;
  onConversationCreated?: (id: string) => void;
}

export function useChat({
  conversationId,
  personaId = "orin",
  onError,
  onConversationCreated,
}: UseChatOptions) {
  const api = useApi();
  const [isConnected, setIsConnected] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [streamingMessage, setStreamingMessage] = useState<ChatMessage | null>(
    null,
  );
  const streamingContentRef = useRef("");
  const rafIdRef = useRef<number | null>(null);
  const [toolCalls, setToolCalls] = useState<Map<string, ToolCallState>>(
    new Map(),
  );
  const activeConversationRef = useRef<string | null>(conversationId);
  // Billing-related gateway failure from the last send (out of credits, paid
  // access required, or temporarily unavailable), cleared once a reply
  // completes
  const [billingNotice, setBillingNotice] = useState<BillingNoticeKind | null>(
    null,
  );
  // The last send whose reply failed or came back empty, offered a Retry
  const [failedSend, setFailedSend] = useState<FailedSend | null>(null);

  // Track active conversation for event filtering
  useEffect(() => {
    activeConversationRef.current = conversationId;
  }, [conversationId]);

  // Load messages from local IndexedDB (reactive). Undefined until IndexedDB
  // has answered, so an opened conversation can show a loading state rather
  // than the empty chat before its messages appear
  const localMessages = useLiveQuery(async () => {
    if (!conversationId) return [];
    return localDb.getMessages(conversationId);
  }, [conversationId]);
  const messagesLoading = !!conversationId && localMessages === undefined;

  // Convert to ChatMessage format and append streaming message
  const messages: ChatMessage[] = useMemo(
    () => [
      ...(localMessages ?? []).map((m) => ({
        id: m.id,
        role: m.role as "user" | "assistant",
        content: m.content,
        timestamp: new Date(m.timestamp),
        isError: m.isError,
        attachments: m.attachments,
        gatewayId: m.gatewayId,
      })),
      ...(streamingMessage ? [streamingMessage] : []),
    ],
    [localMessages, streamingMessage],
  );

  // Pre-connect WebSocket when conversation is active
  useEffect(() => {
    if (conversationId && api.connect) {
      api.connect(conversationId);
    }
  }, [conversationId, api]);

  // Always mark as connected — WebSocket connects lazily on first message
  useEffect(() => {
    setIsConnected(true);
  }, []);

  // The reply this view is watching, if any
  const watchedTurnRef = useRef<string | null>(null);

  /** Show that a reply is on its way */
  const showWaiting = useCallback((turnId: string) => {
    watchedTurnRef.current = turnId;
    streamingContentRef.current = "";
    setStreamingMessage({
      id: `streaming-${Date.now()}`,
      role: "assistant",
      content: "",
      timestamp: new Date(),
      isStreaming: true,
    });
    setIsLoading(true);
  }, []);

  /** What this view does as a reply comes in, however it was asked for */
  const replyHandlers = useCallback(
    (reply: {
      conversationId: string;
      turnId: string;
      messageId: string;
      content: string;
      attached: ComposerAttachment[];
      /** Whether the message can be sent again as it was */
      canResend: boolean;
      /** The gateway's id for the reply this one replaces */
      replaces?: string;
    }) => {
      const stopWaiting = () => {
        // Another reply took this view over
        if (watchedTurnRef.current !== reply.turnId) return;
        watchedTurnRef.current = null;
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
        streamingContentRef.current = "";
        setIsLoading(false);
        setStreamingMessage(null);
        setToolCalls(new Map());
      };

      // Show a failed reply in the conversation and offer to retry the send
      const failReply = async (
        error: string,
        { retryable, turnId }: { retryable: boolean; turnId?: string },
      ) => {
        const failed = await localDb.settleTurn(
          reply.conversationId,
          reply.turnId,
          { content: error, isError: true },
        );
        if (failed && retryable && reply.canResend) {
          setFailedSend({
            conversationId: reply.conversationId,
            content: reply.content,
            attached: reply.attached,
            messageIds: [reply.messageId, failed.id],
            turnId,
            replaces: reply.replaces,
          });
        }
      };

      return {
        // Batched via rAF to cap renders at ~60fps
        onToken: (token: string) => {
          if (watchedTurnRef.current !== reply.turnId) return;
          streamingContentRef.current += token;
          if (rafIdRef.current === null) {
            rafIdRef.current = requestAnimationFrame(() => {
              rafIdRef.current = null;
              setStreamingMessage((prev) =>
                prev ? { ...prev, content: streamingContentRef.current } : null,
              );
            });
          }
        },
        onComplete: async (message: Message) => {
          stopWaiting();
          setBillingNotice(null);

          // A reply with nothing in it is shown as a failed reply to retry,
          // never dropped silently
          if (message.content.trim()) {
            await localDb.settleTurn(reply.conversationId, reply.turnId, {
              content: message.content,
              gatewayId: message.gatewayId,
            });
          } else {
            await failReply(EMPTY_REPLY_MESSAGE, { retryable: true });
          }
        },
        onError: async (error: string, code?: string) => {
          const kind = getChatErrorKind(code);
          if (kind !== "other") setBillingNotice(kind);
          stopWaiting();
          await failReply(error, {
            retryable: canRetryChatError(code),
            // The gateway may have finished it out of this app's reach
            turnId: code === "gateway_unreachable" ? reply.turnId : undefined,
          });
        },
        onToolStart: (toolId: string, name: string) => {
          setToolCalls((prev) =>
            new Map(prev).set(toolId, { toolId, name, status: "pending" }),
          );
        },
        onToolResult: (
          toolId: string,
          name: string,
          invocation: string,
          output: string,
          isError: boolean,
        ) => {
          setToolCalls((prev) =>
            new Map(prev).set(toolId, {
              toolId,
              name,
              status: isError ? "error" : "done",
              invocation,
              output,
            }),
          );
        },
        onRestart: () => {
          if (watchedTurnRef.current !== reply.turnId) return;
          streamingContentRef.current = "";
          setToolCalls(new Map());
        },
        onTextRestart: () => {
          if (watchedTurnRef.current !== reply.turnId) return;
          streamingContentRef.current = "";
          setStreamingMessage((prev) =>
            prev ? { ...prev, content: "" } : null,
          );
        },
        onDetach: stopWaiting,
      };
    },
    [],
  );

  // Pick up a reply this conversation still waits for: the app was closed,
  // or another conversation was opened, before it came
  useEffect(() => {
    if (!conversationId || !api.resumeReply) return;
    let left = false;

    void localDb.getPendingTurn(conversationId).then((pending) => {
      if (left || !pending || watchedTurnRef.current) return;
      const { turn, message } = pending;
      showWaiting(turn.turnId);
      void api.resumeReply?.(
        conversationId,
        turn.turnId,
        replyHandlers({
          conversationId,
          turnId: turn.turnId,
          messageId: turn.messageId,
          content: message.content,
          attached: [],
          canResend: !message.attachments?.length,
        }),
      );
    });

    return () => {
      left = true;
    };
  }, [conversationId, api, replyHandlers, showWaiting]);

  /**
   * Send a message, with any attachments. Attachments are checked first
   * (metadata removed, files read, and on the web app images screened); a
   * refusal returns its reason and nothing is sent or kept
   */
  const sendMessage = useCallback(
    async (
      content: string,
      attached: ComposerAttachment[] = [],
      turnId: string = crypto.randomUUID(),
      replaces?: string,
    ): Promise<{ ok: boolean; error?: string; code?: string }> => {
      if ((!content.trim() && !attached.length) || isLoading) {
        return { ok: false };
      }
      setFailedSend(null);

      let outgoing: OutgoingAttachments | undefined;
      let kept: localDb.NewAttachment[] = [];

      if (attached.length) {
        const files = attached.filter((a) => a.kind === "document");
        let prepared: PreparedAttachments;

        try {
          const input = {
            images: attached
              .filter((a) => a.kind === "image")
              .map(({ mediaType, data, name }) => ({ mediaType, data, name })),
            files: files.map(({ mediaType, data, name }) => ({
              mediaType,
              data,
              name,
            })),
          };
          // The web app's server checks attachments; the native app has no
          // server, so it prepares them itself for the user's own gateway
          prepared = isNative()
            ? await prepareLocalAttachments(input)
            : await prepareChatAttachments({ data: input });
        } catch {
          return {
            ok: false,
            error: "Attachments couldn't be sent. Try again in a moment.",
          };
        }

        if (!prepared.ok) return toSendFailure(prepared);

        outgoing = prepared.attachments;
        // Kept as sent: the screened image without its metadata, and the
        // text the assistant read from each file
        kept = [
          ...outgoing.images.map((image) => ({
            kind: "image" as const,
            name: image.name ?? "Image",
            mediaType: image.mediaType,
            data: image.data,
          })),
          ...outgoing.documents.map((document, index) => ({
            kind: "file" as const,
            name: document.name,
            mediaType: files[index]?.mediaType ?? "text/plain",
            text: document.text,
            detail: document.kind,
          })),
        ];
      }

      const title = content.trim() || kept[0]?.name || "New conversation";

      let targetConversation = conversationId;
      let isNewConversation = false;

      // Auto-create conversation if none selected
      if (!targetConversation) {
        try {
          // Create conversation locally
          const conv = await localDb.createConversation(
            personaId,
            title.slice(0, 50) + (title.length > 50 ? "..." : ""),
          );
          targetConversation = conv.id;
          isNewConversation = true;
        } catch (_err) {
          onError?.("Failed to create conversation");
          return { ok: false };
        }
      } else {
        await localDb.ensureConversation(
          targetConversation,
          personaId,
          savedChatTitle(title),
        );
      }

      // Update ref immediately for event filtering
      activeConversationRef.current = targetConversation;

      // Ensure gateway is using the correct persona before sending
      // This guards against the UI showing one persona while the
      // gateway has a different one active (e.g. after a failed
      // initial sync during page load)
      // Skip sync in no-persona mode — the gateway has no endpoint for NO_PERSONA_ID
      if (
        personaId &&
        personaId !== NO_PERSONA_ID &&
        syncedPersonaId !== personaId
      ) {
        try {
          await api.switchPersona(personaId);
          syncedPersonaId = personaId;
        } catch {
          // Best effort — gateway may be unreachable
        }
      }

      // Save user message to local DB, with what was sent with it
      const sent = await localDb.addMessage(
        targetConversation,
        "user",
        content.trim(),
        { attachments: kept },
      );

      await localDb.setPendingTurn(targetConversation, {
        turnId,
        messageId: sent.id,
      });
      showWaiting(turnId);

      const handlers = replyHandlers({
        conversationId: targetConversation,
        turnId,
        messageId: sent.id,
        content,
        attached,
        canResend: true,
        replaces,
      });

      // Send message to gateway for AI response
      // NOTE: must happen before onConversationCreated (which triggers
      // navigate) to avoid a race where the navigation effect calls
      // api.connect() while the WebSocket is still in CONNECTING state
      await api.sendMessage(
        targetConversation,
        content.trim(),
        handlers.onToken,
        handlers.onComplete,
        handlers.onError,
        // Pass NO_PERSONA_ID through so the gateway skips the system prompt
        personaId,
        handlers.onToolStart,
        handlers.onToolResult,
        outgoing,
        turnId,
        {
          onRestart: handlers.onRestart,
          onTextRestart: handlers.onTextRestart,
          onDetach: handlers.onDetach,
          replaces,
        },
      );

      // Navigate to new conversation after WebSocket is established
      if (isNewConversation) {
        onConversationCreated?.(targetConversation);
      }

      return { ok: true };
    },
    [
      conversationId,
      personaId,
      isLoading,
      api,
      onError,
      onConversationCreated,
      replyHandlers,
      showWaiting,
    ],
  );

  // A Retry belongs to the conversation it failed in
  const retryable =
    failedSend && failedSend.conversationId === conversationId && !isLoading
      ? failedSend
      : null;

  /**
   * Send the failed message again as it was sent, replacing it and its
   * failed reply so the conversation shows it once
   */
  const retry = useCallback(async () => {
    if (!retryable) return;
    setFailedSend(null);
    await localDb.deleteMessages(retryable.messageIds);
    await sendMessage(
      retryable.content,
      retryable.attached,
      retryable.turnId,
      retryable.replaces,
    );
  }, [retryable, sendMessage]);

  // An older gateway can do neither, so neither is offered
  const onFeaturesChange = api.onFeaturesChange ?? noFeatureChanges;
  const canStop = useSyncExternalStore(
    onFeaturesChange,
    () => api.hasFeature?.("stop") ?? false,
    () => false,
  );
  const canReplace = useSyncExternalStore(
    onFeaturesChange,
    () => api.hasFeature?.("replace") ?? false,
    () => false,
  );

  /** Stop the reply being written, keeping what it said */
  const stop = useCallback(() => {
    if (watchedTurnRef.current) api.stopReply?.(watchedTurnRef.current);
  }, [api]);

  const replaceable = useMemo(
    () => (canReplace && !isLoading ? answerAgain(messages) : null),
    [canReplace, isLoading, messages],
  );

  /** Ask for a new answer to the last message, in place of its reply */
  const regenerate = useCallback(async () => {
    if (!replaceable) return;
    await localDb.deleteMessages(replaceable.messageIds);
    await sendMessage(replaceable.content, [], undefined, replaceable.replaces);
  }, [replaceable, sendMessage]);

  const clearMessages = useCallback(() => {
    setStreamingMessage(null);
  }, []);

  return {
    messages,
    messagesLoading,
    isConnected,
    isLoading,
    toolCalls,
    billingNotice,
    sendMessage,
    retry: retryable ? retry : undefined,
    stop: canStop ? stop : undefined,
    regenerate: replaceable ? regenerate : undefined,
    clearMessages,
  };
}
