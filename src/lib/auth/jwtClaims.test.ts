import { describe, expect, test } from "bun:test";

import { readJwtClaims } from "./jwtClaims";

/** An unsigned JWT carrying the given claims */
const jwt = (claims: Record<string, unknown>) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;

describe("readJwtClaims", () => {
  test("reads the expiry and subject", () => {
    expect(readJwtClaims(jwt({ sub: "user-1", exp: 1_900 }))).toEqual({
      sub: "user-1",
      exp: 1_900,
    });
  });

  test("decodes base64url payloads that atob alone rejects", () => {
    // `>>>` and `???` encode to the base64url-only characters `-` and `_`
    const token = jwt({ sub: "user-1", note: ">>>???~~~", exp: 1_900 });
    expect(token.split(".")[1]).toMatch(/[-_]/);
    expect(readJwtClaims(token)?.exp).toBe(1_900);
  });

  test("returns null for a token that is not a JWT", () => {
    expect(readJwtClaims("opaque-token")).toBeNull();
    expect(readJwtClaims("a.not-json.c")).toBeNull();
  });
});
