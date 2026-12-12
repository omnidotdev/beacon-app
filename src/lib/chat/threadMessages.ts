import type {
  ChatPart,
  ChatToolArg,
  ChatMessage as ThreadMessage,
} from "@omnidotdev/thornberry/ai-chat-thread";
import type { ReactNode } from "react";
import type { ToolCallState } from "@/hooks/useChat";
import type { ChatMessage } from "@/lib/api";

type ToolCallPart = Extract<ChatPart, { type: "tool-call" }>;

/** Who runs the tools, shown at the top of each tool card */
interface ToolRunner {
  label: string;
  icon?: ReactNode;
}

/**
 * Turn the gateway's one-line summary of a tool call into the card's rows. The
 * gateway sends either "<tool>: <value>" (the query, path, command, URL, or
 * pattern the tool was given, without the argument's name) or the call's
 * arguments as JSON, cut to 60 characters. Whole JSON becomes one row per
 * argument; anything else shows as the card's single row
 */
export function toolCallRows(
  name: string,
  invocation?: string,
): Pick<ToolCallPart, "args" | "detail"> {
  const summary = invocation?.trim();
  if (!summary) return {};

  // The tool id already heads the card, so show only the value
  const prefix = `${name}: `;
  if (summary.startsWith(prefix)) {
    return { detail: summary.slice(prefix.length) };
  }

  try {
    const parsed: unknown = JSON.parse(summary);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const args: ChatToolArg[] = Object.entries(parsed).map(
        ([key, value]) => ({
          name: key,
          value: typeof value === "string" ? value : JSON.stringify(value),
        }),
      );
      return args.length ? { args } : {};
    }
  } catch {
    // Cut-off JSON shows as it came
  }

  return { detail: summary };
}

/**
 * Map Beacon's chat messages onto the shared thread's typed-parts model. Each
 * message's text becomes a text part; the live tool calls (tracked separately
 * while streaming) attach as tool-call cards on the latest assistant message,
 * the same place Beacon rendered them. An empty streaming placeholder is
 * dropped so only the thread's typing indicator shows
 */
export function toThreadMessages(
  messages: ChatMessage[],
  toolCalls: Map<string, ToolCallState> | undefined,
  runner: ToolRunner,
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
            label: runner.label,
            icon: runner.icon,
            ...toolCallRows(tc.name, tc.invocation),
          });
        }
      }
      return { id: m.id, role: m.role, parts };
    });
}
