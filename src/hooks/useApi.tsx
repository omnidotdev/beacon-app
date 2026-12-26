import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react";
import { type ApiClient, createApiClient, getExtendedClient } from "@/lib/api";
import { readJwtClaims } from "@/lib/auth/jwtClaims";
import { isNative } from "@/lib/platform";
import { fetchSession } from "@/server/functions/auth";

const ApiContext = createContext<ApiClient | null>(null);

interface ApiProviderProps {
  children: ReactNode;
  accessToken?: string | null;
}

/**
 * How soon to ask again when a renewal returns the same token: the server
 * renews it only in its last seconds
 */
const SAME_TOKEN_RETRY_MS = 5_000;

/** Parse exp claim from a JWT without verifying signature */
function getTokenExpMs(token: string): number | null {
  const exp = readJwtClaims(token)?.exp;
  return typeof exp === "number" ? exp * 1000 : null;
}

/** Fetch a fresh access token from the server session */
async function refreshToken(): Promise<string | null> {
  // The native app has no web sign-in to renew
  if (isNative()) return null;

  try {
    const { session } = await fetchSession();
    return session?.accessToken ?? null;
  } catch {
    return null;
  }
}

export function ApiProvider({ children, accessToken }: ApiProviderProps) {
  const clientRef = useRef<ApiClient | null>(null);
  if (!clientRef.current) {
    clientRef.current = createApiClient();
  }

  // Set token synchronously during render so it's available before child
  // effects fire (useEffect runs child-first, which would race with the
  // WebSocket pre-connect in useChat)
  const extendedClient = getExtendedClient();
  extendedClient?.setAccessToken(accessToken ?? null);

  // Register the token refresher so the gateway client can fetch fresh
  // tokens on demand (e.g. on WS reconnect or HTTP 401)
  useEffect(() => {
    extendedClient?.setTokenRefresher(refreshToken);
    return () => extendedClient?.setTokenRefresher(null);
  }, [extendedClient]);

  // Proactively refresh the token before it expires, rescheduling after
  // each refresh so the cycle continues for the lifetime of the session
  useEffect(() => {
    if (!accessToken || !extendedClient) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    function schedule(token: string) {
      const expMs = getTokenExpMs(token);
      if (!expMs) return;

      const delay = Math.max(0, expMs - Date.now() - 60_000);

      if (delay <= 0) {
        doRefresh(token);
        return;
      }

      timer = setTimeout(() => doRefresh(token), delay);
    }

    async function doRefresh(current: string) {
      if (cancelled) return;
      const fresh = await refreshToken();
      if (cancelled) return;
      if (!fresh) return;

      // Until the server renews it, in the token's last seconds, the same one
      // comes back: ask again shortly rather than at once, which would call the
      // server back to back for the token's whole last minute
      if (fresh === current) {
        timer = setTimeout(() => doRefresh(current), SAME_TOKEN_RETRY_MS);
        return;
      }

      extendedClient?.setAccessToken(fresh);
      schedule(fresh);
    }

    schedule(accessToken);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [accessToken, extendedClient]);

  return (
    <ApiContext.Provider value={clientRef.current}>
      {children}
    </ApiContext.Provider>
  );
}

export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) {
    throw new Error("useApi must be used within an ApiProvider");
  }
  return client;
}
