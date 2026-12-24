// What the Setup page does when a keyed gateway asks for its key, kept apart
// from the page so it can be tested without rendering it

import { type ConnectionState, getGatewayDiscovery } from "./discovery";

/**
 * Where Setup asks for the key when `state` is a gateway asking for one: the
 * gateway step, with the manual form open on the gateway's address. Null when
 * no gateway is asking
 */
export function keyPrompt(
  state: ConnectionState,
): { step: "gateway"; url: string | undefined } | null {
  if (state.status !== "error" || state.code !== "key_required") return null;
  return { step: "gateway", url: state.url };
}

/**
 * Leave Setup for the app without connecting. A gateway asking for its key
 * now does not send the user back to Setup
 */
export function skipSetup(goToApp: () => void): void {
  getGatewayDiscovery().dismissKeyPrompt();
  goToApp();
}
