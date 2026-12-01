/** The claims read off an access token */
interface AccessTokenClaims {
  /** Expiry, in Unix seconds */
  exp?: number;
  /** The user the token was issued to */
  sub?: string;
}

/**
 * Read a JWT access token's claims without verifying it: only to schedule its
 * renewal or tell whose token it is, never to authorize anything. Null when
 * the token is not a readable JWT
 */
export const readJwtClaims = (token: string): AccessTokenClaims | null => {
  const payload = token.split(".")[1];
  if (!payload) return null;

  try {
    // JWT segments are unpadded base64url, which atob rejects as is
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(
      base64.length + ((4 - (base64.length % 4)) % 4),
      "=",
    );
    const claims: unknown = JSON.parse(atob(padded));

    return claims && typeof claims === "object"
      ? (claims as AccessTokenClaims)
      : null;
  } catch {
    return null;
  }
};
