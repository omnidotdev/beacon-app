import { useQuery } from "@tanstack/react-query";
import bringSavedChat from "@/lib/chat/bringSavedChat";
import * as localDb from "@/lib/db/conversations";
import { useApi } from "./useApi";

/**
 * Bring an opened conversation up to date with what the gateway keeps, so one
 * held on another device opens here. `isOpening` holds only while a
 * conversation this device has nothing of is on its way, and `isError` only
 * when that one could not be brought
 */
export function useSavedChat(conversationId: string | null, personaId: string) {
  const api = useApi();

  const { data, isPending, refetch } = useQuery({
    queryKey: ["conversations", "saved", conversationId],
    enabled: conversationId !== null && !!api.getSavedMessages,
    // Another device may have added to it since it was last open
    staleTime: 0,
    // One kept here opens offline too
    networkMode: "always",
    queryFn: async () => {
      if (!conversationId) return "ready";
      const isHere = await localDb.conversationExists(conversationId);
      const bringing = bringSavedChat(api, conversationId, personaId).then(
        () => "ready" as const,
        () => "failed" as const,
      );
      // One kept here shows at once and catches up behind
      return isHere ? "ready" : bringing;
    },
  });

  const waits = conversationId !== null && !!api.getSavedMessages;
  return {
    isOpening: waits && isPending,
    isError: waits && data === "failed",
    retry: refetch,
  };
}
