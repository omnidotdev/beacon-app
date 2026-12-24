import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { getGatewayDiscovery } from "@/lib/gateway/discovery";

/**
 * Send the user to Setup whenever the connected self-hosted gateway refuses
 * its API key, on any page of the app, so they can enter it again there,
 * including a request made before the page opened. A request the user
 * skipped in Setup does not send them back
 */
export function useGatewayKeyPrompt() {
  const navigate = useNavigate();

  useEffect(
    () =>
      getGatewayDiscovery().onKeyRequired(() => {
        void navigate({ to: "/setup" });
      }),
    [navigate],
  );
}
