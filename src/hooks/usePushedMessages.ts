import { useEffect, useRef } from "react";
import savePushedMessage from "@/lib/chat/pushedMessage";
import { useApi } from "./useApi";
import { usePersona } from "./useConversations";

/**
 * Save every result the gateway delivers on its own (a scheduled run's) as
 * its own message, on any page of the app, so none is dropped while no chat
 * is open
 */
export function usePushedMessages() {
  const api = useApi();
  const { data: persona } = usePersona();
  const personaIdRef = useRef(persona?.id ?? "orin");

  useEffect(() => {
    personaIdRef.current = persona?.id ?? "orin";
  }, [persona?.id]);

  useEffect(() => {
    if (!api.onPushedMessage) return;
    return api.onPushedMessage((content, conversationId) => {
      void savePushedMessage(content, conversationId, personaIdRef.current);
    });
  }, [api]);
}
