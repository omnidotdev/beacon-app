import type { SystemStatus } from "@/lib/api";

/**
 * Whether the gateway has a model to chat with. True or false only when
 * that is actually known: a status that has not arrived yet, or could not be
 * fetched (the gateway unreachable at launch or while the app is in the
 * background), is unknown, never "no provider"
 */
function modelLoadedFrom({
  status,
  hasConfiguredProvider,
}: {
  /** The last status the gateway reported, if any */
  status?: SystemStatus | null;
  /** A provider is configured (env-level or BYOK) */
  hasConfiguredProvider?: boolean;
}): boolean | undefined {
  if (hasConfiguredProvider) return true;
  if (!status) return undefined;
  return !!status.model;
}

/** Composer placeholder, kept short enough for one line on a phone */
function composerPlaceholder({
  isConnected,
  modelLoaded,
}: {
  isConnected: boolean;
  modelLoaded?: boolean;
}): string {
  if (!isConnected) return "Connecting...";
  if (modelLoaded === false) return "Add an AI model in Settings to chat";
  return "Message...";
}

export { composerPlaceholder, modelLoadedFrom };
