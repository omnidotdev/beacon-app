import type {
  ChatPart,
  ChatMessage as ThreadMessage,
} from "@omnidotdev/thornberry/ai-chat-thread";
import { AiChatThread } from "@omnidotdev/thornberry/ai-chat-thread";
import type { ComposerAttachment } from "@omnidotdev/thornberry/attachment-composer";
import { useAttachments } from "@omnidotdev/thornberry/attachment-composer";
import { Link, useRouteContext } from "@tanstack/react-router";
import {
  ArrowRight,
  Coins,
  CreditCard,
  Gift,
  KeyRound,
  LogIn,
  RotateCcw,
  Settings,
  User,
} from "lucide-react";
import { useState } from "react";
import { useCardOffer } from "@/hooks";
import type { ToolCallState } from "@/hooks/useChat";
import type { ChatMessage, PersonaInfo } from "@/lib/api";
import signIn from "@/lib/auth/signIn";
import { cardOfferLink } from "@/lib/billing/cardOffer";
import { upgradePlanUrl } from "@/lib/billing/hubLinks";
import { personalWorkspace } from "@/lib/billing/personalWorkspace";
import { examplePromptsFor } from "@/lib/chat/examplePrompts";
import { ACCOUNT_URL, BASE_URL } from "@/lib/config/env.config";
import type { BillingNoticeKind } from "@/lib/gateway/chatErrorCode";
import { NO_PERSONA_ID } from "@/lib/persona";
import { isNative } from "@/lib/platform";
import buyCreditsUrl from "@/lib/util/buyCreditsUrl";
import DictationButton, { type DictationIssue } from "./DictationButton";
import Markdown from "./Markdown";
import { BeaconLogo } from "./Sidebar";

interface UserInfo {
  name?: string | null;
  image?: string | null;
}

interface ChatViewProps {
  messages: ChatMessage[];
  /** A saved conversation's messages are still loading */
  messagesLoading?: boolean;
  isLoading: boolean;
  isConnected: boolean;
  /** Send a message with any attachments; a refusal returns its reason */
  onSendMessage: (
    content: string,
    attachments?: ComposerAttachment[],
  ) => Promise<{ ok: boolean; error?: string }>;
  error?: string | null;
  voiceAvailable?: boolean;
  onVoiceStart?: () => void;
  persona?: PersonaInfo;
  personaLoading?: boolean;
  user?: UserInfo | null;
  modelLoaded?: boolean;
  toolCalls?: Map<string, ToolCallState>;
  /** Billing-related gateway failure from the last send */
  billingNotice?: BillingNoticeKind | null;
  /** Send the last message again after its reply failed */
  onRetry?: () => void;
}

/**
 * Map Beacon's chat messages onto the shared thread's typed-parts model. Each
 * message's text becomes a text part; the live tool calls (tracked separately
 * while streaming) attach as tool-call parts on the latest assistant message,
 * the same place Beacon rendered them. An empty streaming placeholder is
 * dropped so only the thread's typing indicator shows.
 */
function toThreadMessages(
  messages: ChatMessage[],
  toolCalls?: Map<string, ToolCallState>,
): ThreadMessage[] {
  const lastIndex = messages.length - 1;
  return messages
    .filter((m, i) => {
      const toolsHere =
        i === lastIndex &&
        m.role === "assistant" &&
        !!toolCalls &&
        toolCalls.size > 0;
      // Keep a message if it has content, attachments, or the live tool calls
      return Boolean(m.content) || Boolean(m.attachments?.length) || toolsHere;
    })
    .map((m, i, kept) => {
      const parts: ChatPart[] = [];
      // What was sent with a message shows above its text, as it was sent
      for (const attachment of m.attachments ?? []) {
        parts.push(
          attachment.kind === "image" && attachment.src
            ? { type: "image", src: attachment.src, name: attachment.name }
            : {
                type: "file",
                name: attachment.name,
                detail: attachment.detail,
              },
        );
      }
      if (m.content) parts.push({ type: "text", text: m.content });
      const isLastKept = i === kept.length - 1;
      if (isLastKept && m.role === "assistant" && toolCalls) {
        for (const tc of toolCalls.values()) {
          parts.push({
            type: "tool-call",
            name: tc.name,
            status: tc.status,
            detail: tc.invocation,
          });
        }
      }
      return { id: m.id, role: m.role, parts };
    });
}

function ChatView({
  messages,
  messagesLoading = false,
  isLoading,
  isConnected,
  onSendMessage,
  error,
  persona,
  personaLoading,
  user,
  modelLoaded,
  toolCalls,
  billingNotice,
  onRetry,
}: ChatViewProps) {
  const [input, setInput] = useState("");
  const [dictationIssue, setDictationIssue] = useState<DictationIssue | null>(
    null,
  );

  const canSend = isConnected && modelLoaded !== false;
  // Attachments are checked by the web app's server before sending, so the
  // desktop app (which talks to its own gateway) has none, and they need an
  // account to be kept with
  const canAttach = !isNative() && Boolean(user);
  const files = useAttachments({ disabled: isLoading || !canSend });

  const handleSend = async () => {
    const attached = files.attachments;
    if ((!input.trim() && !attached.length) || isLoading || !canSend) return;
    const draft = input;
    setInput("");
    files.clear();
    const result = await onSendMessage(draft, attached);
    // A refused attachment keeps the message in the composer to fix and resend
    if (result && !result.ok && result.error) {
      setInput((current) => current || draft);
      files.restore(attached);
      files.setError(result.error);
    }
  };

  const placeholder = !isConnected
    ? "Connecting..."
    : modelLoaded === false
      ? "Connect an AI provider in Settings to start chatting"
      : "Message...";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AiChatThread
        messages={toThreadMessages(messages, toolCalls)}
        status={isLoading ? "streaming" : "idle"}
        input={input}
        onInputChange={setInput}
        onSend={handleSend}
        placeholder={placeholder}
        disabled={!canSend}
        renderText={(text) => <Markdown content={text} />}
        emptyState={
          messagesLoading ? (
            <div
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <span className="inline-flex gap-1">
                <span className="streaming-dot" />
                <span className="streaming-dot" />
                <span className="streaming-dot" />
              </span>
              <span>Loading</span>
            </div>
          ) : (
            <EmptyState
              persona={persona}
              personaLoading={personaLoading}
              user={user}
              modelLoaded={modelLoaded}
            />
          )
        }
        notice={
          billingNotice ? (
            <BillingNotice kind={billingNotice} />
          ) : dictationIssue ? (
            <DictationNotice issue={dictationIssue} />
          ) : error ? (
            <ErrorNotice error={error} />
          ) : onRetry ? (
            <RetryNotice onRetry={onRetry} />
          ) : undefined
        }
        renderAvatar={(message) =>
          message.role === "user" ? (
            <UserAvatar image={user?.image} name={user?.name} />
          ) : (
            <Avatar
              name={persona?.name ?? "Assistant"}
              avatar={persona?.avatar}
              size="sm"
              personaId={persona?.id}
            />
          )
        }
        composerActions={
          <DictationButton
            disabled={!canSend}
            onText={(text) =>
              setInput((draft) =>
                draft.trim() ? `${draft.trim()} ${text}` : text,
              )
            }
            onIssue={setDictationIssue}
          />
        }
        footerHint="Shift+Enter for a new line"
        attachments={canAttach ? files : undefined}
        attachTitle="Attach images, PDFs, or text files (up to 3). They are kept with this conversation and deleted with it."
        // Example asks above an empty chat, matched to the persona; a pick drafts
        // it, never sends it, so they show while still connecting (shown only
        // once connected, they pushed the page up when they appeared)
        suggestions={
          persona && modelLoaded !== false && !messagesLoading
            ? examplePromptsFor(persona.id)
            : undefined
        }
      />
    </div>
  );
}

function EmptyState({
  persona,
  personaLoading,
  user,
  modelLoaded,
}: {
  persona?: PersonaInfo;
  personaLoading?: boolean;
  user?: UserInfo | null;
  modelLoaded?: boolean;
}) {
  const name = persona?.name ?? "Assistant";

  return (
    <div className="flex h-full flex-col items-center justify-center text-center">
      <div className="mb-6 flex items-end -space-x-4">
        {personaLoading ? (
          <div className="h-20 w-20 animate-pulse rounded-full bg-surface-elevated" />
        ) : (
          <Avatar
            name={name}
            avatar={persona?.avatar}
            size="xl"
            personaId={persona?.id}
          />
        )}
        <div className="relative z-10 rounded-full ring-2 ring-primary/20">
          {user?.image ? (
            <img
              src={user.image}
              alt={user.name ?? "You"}
              className="h-12 w-12 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-elevated text-muted-foreground">
              <User size={20} />
            </div>
          )}
        </div>
      </div>
      {personaLoading ? (
        <>
          <div className="mb-2 h-7 w-56 animate-pulse rounded-lg bg-surface-elevated" />
          <div className="h-6 w-64 animate-pulse rounded-lg bg-surface-elevated" />
        </>
      ) : modelLoaded === false ? (
        <>
          <h2 className="mb-2 text-xl font-medium text-text">
            Connect an AI provider to start chatting
          </h2>
          <p className="mb-5 max-w-sm text-muted-foreground">
            Use Omni credits or add your own API key in Settings, then come back
            to chat with {name}
          </p>
          <Link
            to="/settings"
            className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-[#0a0a0f] transition-all hover:glow-primary"
          >
            Go to Settings
            <ArrowRight size={16} />
          </Link>
        </>
      ) : (
        <>
          <h2 className="mb-2 text-xl font-medium text-text">
            Start a conversation with {name}
          </h2>
          <p className="max-w-sm text-muted-foreground">
            Ask a question, get help with a task, or just chat
          </p>
        </>
      )}
    </div>
  );
}

const NOTICE_LINK =
  "inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2 hover:text-primary/80";

/**
 * "Add a card" for the card-verified free AI credits, shown where credits are
 * short and only while Aether reports the offer as live
 */
function AddCardLink({
  workspace,
  loginHint,
}: {
  workspace?: string;
  loginHint?: string | null;
}) {
  const { data: offer } = useCardOffer();
  const link = cardOfferLink(ACCOUNT_URL, offer, workspace, loginHint);

  if (!link) return null;

  return (
    <a href={link.href} className={NOTICE_LINK}>
      <Gift size={14} />
      {link.label}
    </a>
  );
}

/**
 * Out-of-credits, paid-access, sign-in-again, conversation-limit, or temporarily-unavailable
 * notice for a failed send. Beacon spends the personal workspace's credits, so
 * Buy credits, Add a card, and Upgrade target it
 */
function BillingNotice({ kind }: { kind: BillingNoticeKind }) {
  const { session } = useRouteContext({ from: "__root__" });
  const workspace = personalWorkspace(session?.organizations)?.slug;
  // The hub opens as the account Beacon is signed in as
  const loginHint = session?.user?.identityProviderId;

  // Credits are sold on the Omni account hub; empty when no hub is configured
  const buyUrl = buyCreditsUrl(ACCOUNT_URL, { workspace, loginHint });

  if (kind === "ai_unavailable") {
    return (
      <p className="text-amber-400 text-sm">
        The assistant is temporarily unavailable. Please try again in a moment.
      </p>
    );
  }

  // The session names no personal workspace to bill: sign in again
  if (kind === "reauth_required") {
    return (
      <p className="flex flex-wrap items-center gap-2 text-amber-400 text-sm">
        Sign in again to keep using AI.
        <button
          type="button"
          onClick={() => signIn({ redirectUrl: window.location.href })}
          className={NOTICE_LINK}
        >
          <LogIn size={14} />
          Sign in
        </button>
      </p>
    );
  }

  // A new conversation would go past the plan's conversation cap
  if (kind === "conversations_limit") {
    const upgradeUrl = upgradePlanUrl(ACCOUNT_URL, BASE_URL, {
      plan: "pro",
      interval: "month",
      workspace,
      loginHint,
    });

    return (
      <p className="flex flex-wrap items-center gap-2 text-amber-400 text-sm">
        Your plan's conversation limit is reached. Delete a conversation or
        upgrade to start a new one.
        {upgradeUrl && (
          <a href={upgradeUrl} className={NOTICE_LINK}>
            <CreditCard size={14} />
            Upgrade
          </a>
        )}
      </p>
    );
  }

  // Managed AI is for paying accounts: buy credits, upgrade, or bring a key
  if (kind === "payment_required") {
    const upgradeUrl = upgradePlanUrl(ACCOUNT_URL, BASE_URL, {
      plan: "pro",
      interval: "month",
      workspace,
      loginHint,
    });

    return (
      <p className="flex flex-wrap items-center gap-2 text-amber-400 text-sm">
        Beacon AI runs on AI credits.
        <AddCardLink workspace={workspace} loginHint={loginHint} />
        {buyUrl && (
          <a href={buyUrl} className={NOTICE_LINK}>
            <Coins size={14} />
            Buy credits
          </a>
        )}
        {upgradeUrl && (
          <a href={upgradeUrl} className={NOTICE_LINK}>
            <CreditCard size={14} />
            Upgrade
          </a>
        )}
        <Link to="/settings" className={NOTICE_LINK}>
          <KeyRound size={14} />
          Use your own key
        </Link>
      </p>
    );
  }

  return (
    <p className="flex flex-wrap items-center gap-2 text-amber-400 text-sm">
      Your personal workspace is out of AI credits.
      <AddCardLink workspace={workspace} loginHint={loginHint} />
      {buyUrl && (
        <a href={buyUrl} className={NOTICE_LINK}>
          <Coins size={14} />
          Buy credits
        </a>
      )}
      <Link
        to="/settings"
        className="font-medium text-primary underline underline-offset-2 hover:text-primary/80"
      >
        Upgrade
      </Link>
    </p>
  );
}

/** Why dictation produced no text: billing reuses the chat notices */
function DictationNotice({ issue }: { issue: DictationIssue }) {
  const { session } = useRouteContext({ from: "__root__" });

  if (issue === "upgrade") {
    const upgradeUrl = upgradePlanUrl(ACCOUNT_URL, BASE_URL, {
      plan: "pro",
      interval: "month",
      workspace: personalWorkspace(session?.organizations)?.slug,
      loginHint: session?.user?.identityProviderId,
    });

    return (
      <p className="flex flex-wrap items-center gap-2 text-amber-400 text-sm">
        Voice dictation is included with Beacon Pro.
        {upgradeUrl && (
          <a href={upgradeUrl} className={NOTICE_LINK}>
            <CreditCard size={14} />
            Upgrade
          </a>
        )}
      </p>
    );
  }

  if (issue === "microphone_denied") {
    return (
      <p className="text-amber-400 text-sm">
        Allow microphone access in your browser to dictate.
      </p>
    );
  }

  if (issue === "failed") {
    return (
      <p className="text-amber-400 text-sm">
        Couldn't catch that. Please try again.
      </p>
    );
  }

  return <BillingNotice kind={issue} />;
}

/** Offer to send the last message again after its reply failed */
function RetryNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <p className="flex items-center gap-2 text-amber-400 text-sm">
      That reply didn't come through.
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2 hover:text-primary/80"
      >
        <RotateCcw size={14} />
        Retry
      </button>
    </p>
  );
}

function ErrorNotice({ error }: { error: string }) {
  const isProviderError = error.includes("No AI provider configured");

  return (
    <p className="text-red-400 text-sm">
      {isProviderError ? (
        <span className="flex items-center gap-2">
          No AI provider configured.{" "}
          <Link
            to="/settings"
            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2 hover:text-primary/80"
          >
            <Settings size={14} />
            Add an API key
          </Link>
        </span>
      ) : (
        `Error: ${error}`
      )}
    </p>
  );
}

interface AvatarProps {
  name: string;
  avatar?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  personaId?: string;
}

const avatarIconSizes = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
  xl: "h-10 w-10",
};

function Avatar({ name, avatar, size = "md", personaId }: AvatarProps) {
  const sizeClasses = {
    sm: "h-8 w-8 text-xs",
    md: "h-10 w-10 text-sm",
    lg: "h-12 w-12 text-base",
    xl: "h-20 w-20 text-2xl",
  };

  if (avatar) {
    return (
      <img
        src={avatar}
        alt={name}
        className={`${sizeClasses[size]} rounded-full object-cover ring-2 ring-brand-accent/20`}
      />
    );
  }

  if (personaId === NO_PERSONA_ID) {
    return (
      <div
        className={`${sizeClasses[size]} flex items-center justify-center rounded-full bg-gradient-to-br from-primary/30 to-primary/10 text-primary`}
      >
        <BeaconLogo className={avatarIconSizes[size]} />
      </div>
    );
  }

  const initials = name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div
      className={`${sizeClasses[size]} flex items-center justify-center rounded-full bg-gradient-to-br from-brand-accent/30 to-brand-accent/10 font-semibold text-brand-accent`}
    >
      {initials}
    </div>
  );
}

function UserAvatar({
  image,
  name,
}: {
  image?: string | null;
  name?: string | null;
}) {
  if (image) {
    return (
      <img
        src={image}
        alt={name ?? "You"}
        className="h-8 w-8 rounded-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-elevated text-muted-foreground">
      <User size={16} />
    </div>
  );
}

export default ChatView;
