import type { ComposerAttachment } from "@omnidotdev/thornberry/attachment-composer";
import { useLiveQuery } from "dexie-react-hooks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage, Message, OutgoingAttachments } from "@/lib/api";
import * as localDb from "@/lib/db/conversations";
import getChatErrorKind, {
  type BillingNoticeKind,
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

  // Track active conversation for event filtering
  useEffect(() => {
    activeConversationRef.current = conversationId;
  }, [conversationId]);

  // Load messages from local IndexedDB (reactive)
  const localMessages = useLiveQuery(
    async () => {
      if (!conversationId) return [];
      return localDb.getMessages(conversationId);
    },
    [conversationId],
    [] as Message[],
  );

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
      })),
      ...(streamingMessage ? [streamingMessage] : []),
    ],
    [localMessages, streamingMessage],
  );

  // Pre-connect WebSocket when conversation is active (web mode)
  useEffect(() => {
    if (!isNative() && conversationId && api.connect) {
      api.connect(conversationId);
    }
  }, [conversationId, api]);

  // Always mark as connected — WebSocket connects lazily on first message
  useEffect(() => {
    setIsConnected(true);
  }, []);

  /**
   * Send a message, with any attachments. Attachments are checked by the
   * app's server first (screened, metadata removed, files read); a refusal
   * returns its reason and nothing is sent or kept
   */
  const sendMessage = useCallback(
    async (
      content: string,
      attached: ComposerAttachment[] = [],
    ): Promise<{ ok: boolean; error?: string }> => {
      if ((!content.trim() && !attached.length) || isLoading) {
        return { ok: false };
      }

      let outgoing: OutgoingAttachments | undefined;
      let kept: localDb.NewAttachment[] = [];

      if (attached.length) {
        const files = attached.filter((a) => a.kind === "document");
        let prepared: Awaited<ReturnType<typeof prepareChatAttachments>>;

        try {
          prepared = await prepareChatAttachments({
            data: {
              images: attached
                .filter((a) => a.kind === "image")
                .map(({ mediaType, data, name }) => ({
                  mediaType,
                  data,
                  name,
                })),
              files: files.map(({ mediaType, data, name }) => ({
                mediaType,
                data,
                name,
              })),
            },
          });
        } catch {
          return {
            ok: false,
            error: "Attachments couldn't be sent. Try again in a moment.",
          };
        }

        if (!prepared.ok) return { ok: false, error: prepared.error };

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
      await localDb.addMessage(targetConversation, "user", content.trim(), {
        attachments: kept,
      });

      // Add placeholder for streaming assistant response
      const assistantMessage: ChatMessage = {
        id: `streaming-${Date.now()}`,
        role: "assistant",
        content: "",
        timestamp: new Date(),
        isStreaming: true,
      };
      setStreamingMessage(assistantMessage);

      setIsLoading(true);
      streamingContentRef.current = "";

      // Send message to gateway for AI response
      // NOTE: must happen before onConversationCreated (which triggers
      // navigate) to avoid a race where the navigation effect calls
      // api.connect() while the WebSocket is still in CONNECTING state
      await api.sendMessage(
        targetConversation,
        content.trim(),
        // onToken — batch via rAF to cap renders at ~60fps
        (token) => {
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
        // onComplete
        async (message: Message) => {
          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
          }
          setIsLoading(false);
          setStreamingMessage(null);
          setToolCalls(new Map());
          setBillingNotice(null);

          // Save assistant message to local DB
          const finalContent = message.content || streamingContentRef.current;
          if (finalContent && targetConversation) {
            await localDb.addMessage(
              targetConversation,
              "assistant",
              finalContent,
            );
          }

          streamingContentRef.current = "";
        },
        // onError
        async (error, code) => {
          const kind = getChatErrorKind(code);
          if (kind !== "other") setBillingNotice(kind);

          if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
          }
          setIsLoading(false);
          setStreamingMessage(null);
          setToolCalls(new Map());
          if (targetConversation) {
            await localDb.addMessage(targetConversation, "assistant", error, {
              isError: true,
            });
          } else {
            onError?.(error);
          }
          streamingContentRef.current = "";
        },
        // Pass NO_PERSONA_ID through so the gateway skips the system prompt
        personaId,
        // onToolStart
        (toolId, name) => {
          setToolCalls((prev) => {
            const next = new Map(prev);
            next.set(toolId, { toolId, name, status: "pending" });
            return next;
          });
        },
        // onToolResult
        (toolId, name, invocation, output, isError) => {
          setToolCalls((prev) => {
            const next = new Map(prev);
            next.set(toolId, {
              toolId,
              name,
              status: isError ? "error" : "done",
              invocation,
              output,
            });
            return next;
          });
        },
        outgoing,
      );

      // Navigate to new conversation after WebSocket is established
      if (isNewConversation) {
        onConversationCreated?.(targetConversation);
      }

      return { ok: true };
    },
    [conversationId, personaId, isLoading, api, onError, onConversationCreated],
  );

  const clearMessages = useCallback(() => {
    setStreamingMessage(null);
  }, []);

  return {
    messages,
    isConnected,
    isLoading,
    toolCalls,
    billingNotice,
    sendMessage,
    clearMessages,
  };
}
