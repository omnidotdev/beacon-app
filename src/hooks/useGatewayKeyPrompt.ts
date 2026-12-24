import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { getGatewayDiscovery } from "@/lib/gateway/discovery";

/**
 * Send the user to Setup whenever the connected self-hosted gateway refuses
 * its API key, on any page of the app, so they can enter it again there
 */
export function useGatewayKeyPrompt() {
  const navigate = useNavigate();

  useEffect(
    () =>
      getGatewayDiscovery().subscribe((state) => {
        if (state.status === "error" && state.code === "key_required") {
          void navigate({ to: "/setup" });
        }
      }),
    [navigate],
  );
}
