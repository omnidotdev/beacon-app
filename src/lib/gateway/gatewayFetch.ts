import { getGatewayDiscovery } from "./discovery";
import { cachedGatewayKey, GatewayKeyRequiredError } from "./gatewayKey";

/**
 * Fetch a JSON endpoint on the connected beacon-gateway
 * @param path - Gateway path (e.g. `/api/billing/plan`)
 * @param options - Fetch options (pass the user's bearer token in headers)
 */
export async function gatewayFetch<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const state = getGatewayDiscovery().getState();
  const gatewayUrl = state.status === "connected" ? state.gateway.url : null;
  if (!gatewayUrl) {
    throw new Error("Not connected to a gateway");
  }
  // A keyed self-hosted gateway answers only its key, so it replaces any
  // sign-in token the caller passed (set, never appended, so the request
  // carries one Authorization header)
  const key = cachedGatewayKey(gatewayUrl);
  const headers = new Headers(options?.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (key) {
    headers.set("Authorization", `Bearer ${key}`);
  }
  const res = await fetch(`${gatewayUrl}${path}`, { ...options, headers });
  if (res.status === 401 && key) {
    await getGatewayDiscovery().keyRefused(gatewayUrl, key);
    throw new GatewayKeyRequiredError();
  }
  if (!res.ok) {
    throw new Error(`Gateway request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}
