// The API key of a self-hosted gateway that has `BEACON_API_KEY` set
//
// The key is the gateway operator's secret, so it is kept per gateway in the
// safest store the platform has: the OS keychain in the native apps, and
// sessionStorage on the web (cleared when the tab closes, so the web app asks
// again in a new tab). If a native app has no usable keychain, the key is kept
// in memory only and asked for again after a restart. The key travels only in
// an `Authorization` header or a socket's first frame, never in a URL, and is
// never logged

import {
  hasSecureStorage,
  secureDelete,
  secureGet,
  secureSet,
} from "../secureStorage";

const STORAGE_PREFIX = "beacon_gateway_key:";

/** Keys already loaded, by gateway origin */
const loaded = new Map<string, string | null>();

/**
 * The gateway a key belongs to: its origin (scheme, host, and port), so
 * `http://host:18790/` and `http://HOST:18790` share one key. Null for a URL
 * that is not absolute (the cloud gateway's same-origin proxy has no key)
 */
function gatewayKeyOwner(gatewayUrl: string): string | null {
  try {
    return new URL(gatewayUrl).origin.toLowerCase();
  } catch {
    return null;
  }
}

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Load the key stored for `gatewayUrl`, or null when it has none */
export async function loadGatewayKey(
  gatewayUrl: string,
): Promise<string | null> {
  const owner = gatewayKeyOwner(gatewayUrl);
  if (!owner) return null;
  if (loaded.has(owner)) return loaded.get(owner) ?? null;

  let key: string | null;
  if (hasSecureStorage()) {
    try {
      key = await secureGet(STORAGE_PREFIX + owner);
    } catch {
      // The keychain did not answer, which is not the same as holding no
      // key: keep nothing, so the next load asks it again and nothing
      // treats the stored key as missing
      return null;
    }
  } else {
    key = sessionStore()?.getItem(STORAGE_PREFIX + owner) ?? null;
  }
  loaded.set(owner, key);
  return key;
}

/** The key for `gatewayUrl` if it is already loaded (see `loadGatewayKey`) */
export function cachedGatewayKey(gatewayUrl: string): string | null {
  const owner = gatewayKeyOwner(gatewayUrl);
  return owner ? (loaded.get(owner) ?? null) : null;
}

/** Remember `key` for `gatewayUrl` */
export async function saveGatewayKey(
  gatewayUrl: string,
  key: string,
): Promise<void> {
  const owner = gatewayKeyOwner(gatewayUrl);
  const trimmed = key.trim();
  if (!owner || !trimmed) return;
  loaded.set(owner, trimmed);

  if (hasSecureStorage()) {
    // No usable keychain: the key stays in memory for this run only
    await secureSet(STORAGE_PREFIX + owner, trimmed).catch(() => undefined);
  } else {
    sessionStore()?.setItem(STORAGE_PREFIX + owner, trimmed);
  }
}

/**
 * Forget the key for `gatewayUrl` outright. The app forgets a refused key
 * through `forgetRefusedGatewayKey`; tests reset with this
 * @knipignore
 */
export async function forgetGatewayKey(gatewayUrl: string): Promise<void> {
  const owner = gatewayKeyOwner(gatewayUrl);
  if (!owner) return;
  loaded.set(owner, null);

  if (hasSecureStorage()) {
    await secureDelete(STORAGE_PREFIX + owner).catch(() => undefined);
  } else {
    sessionStore()?.removeItem(STORAGE_PREFIX + owner);
  }
}

/**
 * Forget `refusedKey` for `gatewayUrl` if it is still the stored key, so a
 * late refusal of an older key never removes one entered since. Returns
 * whether it was forgotten
 */
export async function forgetRefusedGatewayKey(
  gatewayUrl: string,
  refusedKey: string | null,
): Promise<boolean> {
  if (!refusedKey || cachedGatewayKey(gatewayUrl) !== refusedKey) return false;
  await forgetGatewayKey(gatewayUrl);
  return true;
}

/**
 * Stop using the key for `gatewayUrl` for the rest of this run, keeping it in
 * storage, for when it is unclear the gateway really has no key
 */
export function setGatewayKeyAsideForRun(gatewayUrl: string): void {
  const owner = gatewayKeyOwner(gatewayUrl);
  if (owner) loaded.set(owner, null);
}

/**
 * The `Authorization` header for a request to `gatewayUrl`: its key when it
 * has one (a keyed gateway answers only the key), otherwise `accessToken`
 */
export function gatewayAuthHeaders(
  gatewayUrl: string,
  accessToken?: string | null,
): Record<string, string> {
  const key = cachedGatewayKey(gatewayUrl);
  const bearer = key ?? accessToken;
  return bearer ? { Authorization: `Bearer ${bearer}` } : {};
}

/** A gateway refused a request for lacking its key, or for a wrong one */
export class GatewayKeyRequiredError extends Error {
  // Private, so logging the error never prints the key
  readonly #sentKey: string | null;

  /** @param sentKey - the key the refused request sent, or null for none */
  constructor(sentKey: string | null = null) {
    super("This gateway needs its API key.");
    this.name = "GatewayKeyRequiredError";
    this.#sentKey = sentKey;
  }

  /** The key the refused request sent, or null when it sent none */
  get sentKey(): string | null {
    return this.#sentKey;
  }
}
