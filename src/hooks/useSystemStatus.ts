import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { getExtendedClient } from "@/lib/api";
import { useApi } from "./useApi";

/** How often to ask again while no model is known, so a model added on the gateway shows up */
const NO_MODEL_REFETCH_MS = 30_000;

/**
 * The gateway's system status (version, active model, voice). Fetched again
 * when the app comes back to the foreground, the network or the gateway
 * connection returns, and every half minute while no model is known. A
 * failed fetch leaves the status unknown rather than reporting no model
 */
export function useSystemStatus() {
  const api = useApi();
  const queryClient = useQueryClient();

  // Ask again whenever the gateway connection is (re)established
  useEffect(() => {
    const client = getExtendedClient();
    if (!client) return;

    let wasConnected = client.getConnectionState().status === "connected";
    return client.subscribeToConnectionState((state) => {
      const connected = state.status === "connected";
      if (connected && !wasConnected) {
        queryClient.invalidateQueries({ queryKey: ["status"] });
      }
      wasConnected = connected;
    });
  }, [queryClient]);

  return useQuery({
    queryKey: ["status"],
    queryFn: () => api.getStatus(),
    staleTime: 10_000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    refetchInterval: (query) =>
      query.state.data?.model ? false : NO_MODEL_REFETCH_MS,
    retry: 3,
    retryDelay: (attempt) => Math.min(1_000 * 2 ** attempt, 8_000),
  });
}
