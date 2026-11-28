import app from "./app.config";

// Build-time vars take precedence to prevent SSR hydration mismatch
const env =
  typeof window === "undefined"
    ? { ...process.env, ...import.meta.env }
    : import.meta.env;

/**
 * Environment variables
 */
export const {
  // Core URLs
  VITE_BASE_URL: BASE_URL,
  VITE_API_BASE_URL: API_BASE_URL,
  VITE_AUTH_BASE_URL: AUTH_BASE_URL,
  VITE_SYNAPSE_API_URL: SYNAPSE_API_URL,
  VITE_AUTH_URL: AUTH_URL,
  // Auth (server-side secrets)
  AUTH_CLIENT_ID,
  AUTH_CLIENT_SECRET,
} = env;

// Internal auth URL for server-to-server communication (Docker service name)
// Falls back to AUTH_BASE_URL for non-Docker environments
export const AUTH_INTERNAL_URL =
  typeof window === "undefined"
    ? process.env.AUTH_INTERNAL_URL || AUTH_BASE_URL
    : AUTH_BASE_URL;

// SSR-safe: try non-prefixed (process.env) then VITE_-prefixed (import.meta.env), fallback to known production URL
export const ACCOUNT_URL =
  env.ACCOUNT_URL || env.VITE_ACCOUNT_URL || app.links.account;

const API_BASE = API_BASE_URL ?? "/api";
export const API_GRAPHQL_URL = `${API_BASE}/graphql`;

// Environment helpers
export const isDevEnv = import.meta.env.DEV;

// Startup warnings for optional integrations
if (!SYNAPSE_API_URL)
  console.warn("SYNAPSE_API_URL not set, notifications disabled");
if (!AUTH_URL) console.warn("AUTH_URL not set, identity integration disabled");

// Chat attachments: images are screened through See Less and signed for the
// gateway before sending; without these, production refuses images (files
// still work)
if (typeof window === "undefined") {
  if (!process.env.SEE_LESS_URL || !process.env.SEE_LESS_API_KEY)
    console.warn(
      "SEE_LESS_URL/SEE_LESS_API_KEY not set, image attachments refused in production",
    );
  if (!process.env.BEACON_ATTACHMENT_SECRET)
    console.warn(
      "BEACON_ATTACHMENT_SECRET not set, image attachments refused in production",
    );
}
