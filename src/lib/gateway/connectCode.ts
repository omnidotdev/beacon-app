// The QR code `beacon connect` shows on the gateway's computer: where the
// gateway is and its API key, so a phone connects without typing either. It is
// plain JSON rather than a link, so the key never lands in a URL

import { isAllowedGatewayUrl } from "./localAddress";

/** Longest wait for one of the gateway's addresses to answer */
const ANSWER_TIMEOUT_MS = 5000;

/** Most addresses tried from one code */
const MAX_URLS = 8;

/** Shown when a scanned code is not a gateway's */
export const NOT_A_CONNECT_CODE =
  "That isn't a Beacon connect code. Run `beacon connect` on the gateway's computer and scan the code it shows.";

/** Shown when no address in the code answers */
export const GATEWAY_UNREACHABLE =
  "Couldn't reach that gateway. Check that this phone is on the same network as the gateway's computer.";

interface ConnectCode {
  /** The gateway's addresses, best first */
  urls: string[];
  /** Its API key, null when it has none */
  key: string | null;
}

/**
 * Read a scanned code
 *
 * @throws {Error} When it is not a connect code, or none of its addresses is
 * one the app may reach
 */
export function parseConnectCode(content: string): ConnectCode {
  let data: Record<string, unknown> | null = null;
  try {
    data = JSON.parse(content);
  } catch {
    // Not JSON, so not a connect code
  }
  if (data?.beacon !== 1 || !Array.isArray(data.urls)) {
    throw new Error(NOT_A_CONNECT_CODE);
  }

  const urls = data.urls
    .filter((url): url is string => typeof url === "string")
    .filter((url) => URL.canParse(url) && isAllowedGatewayUrl(url))
    .map((url) => new URL(url).origin)
    .slice(0, MAX_URLS);
  if (urls.length === 0) throw new Error(NOT_A_CONNECT_CODE);

  const key = typeof data.key === "string" ? data.key.trim() : "";
  return { urls, key: key || null };
}

/**
 * The first of `urls` to answer. A computer on two networks has an address the
 * phone cannot reach, so all are tried at once. The key is not sent
 *
 * @throws {Error} When none answers
 */
export async function reachableUrl(urls: string[]): Promise<string> {
  try {
    return await Promise.any(
      urls.map(async (url) => {
        const response = await fetch(`${url}/health`, {
          signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`answered ${response.status}`);
        return url;
      }),
    );
  } catch {
    throw new Error(GATEWAY_UNREACHABLE);
  }
}
