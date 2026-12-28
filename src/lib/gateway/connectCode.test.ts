import { afterEach, describe, expect, it } from "bun:test";

import {
  GATEWAY_UNREACHABLE,
  NOT_A_CONNECT_CODE,
  parseConnectCode,
  reachableUrl,
} from "./connectCode";

const code = (fields: Record<string, unknown>) =>
  JSON.stringify({ beacon: 1, ...fields });

describe("parseConnectCode", () => {
  it("reads the addresses and the key", () => {
    expect(
      parseConnectCode(
        code({ urls: ["http://10.0.0.5:18790"], key: "abcde-fghjk" }),
      ),
    ).toEqual({ urls: ["http://10.0.0.5:18790"], key: "abcde-fghjk" });
  });

  it("reads a gateway with no key", () => {
    const urls = ["http://10.0.0.5:18790"];
    expect(parseConnectCode(code({ urls })).key).toBeNull();
    expect(parseConnectCode(code({ urls, key: " " })).key).toBeNull();
  });

  it("drops an address the app may not reach over plain http", () => {
    expect(
      parseConnectCode(
        code({
          urls: [
            "http://gateway.example.com",
            "javascript:alert(1)",
            7,
            "https://gateway.example.com/path?x=1",
          ],
        }),
      ).urls,
    ).toEqual(["https://gateway.example.com"]);
  });

  it("refuses anything that is not a connect code", () => {
    for (const content of [
      "hello",
      "null",
      "[]",
      "https://omni.dev",
      '{"urls":["http://10.0.0.5:18790"]}',
      code({}),
      code({ urls: [] }),
      code({ urls: ["http://gateway.example.com"] }),
    ]) {
      expect(() => parseConnectCode(content)).toThrow(NOT_A_CONNECT_CODE);
    }
  });
});

describe("reachableUrl", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("picks the address that answers, without sending a key", async () => {
    const asked: [string, RequestInit | undefined][] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      asked.push([url, init]);
      if (url.includes("10.0.0.2")) throw new TypeError("unreachable");
      return new Response("ok");
    }) as unknown as typeof fetch;

    expect(
      await reachableUrl(["http://10.0.0.2:18790", "http://10.0.0.5:18790"]),
    ).toBe("http://10.0.0.5:18790");
    expect(asked.map(([url]) => url)).toContain("http://10.0.0.5:18790/health");
    expect(asked.every(([, init]) => !init?.headers)).toBe(true);
  });

  it("says so when none answers", async () => {
    globalThis.fetch = (async () => {
      throw new TypeError("unreachable");
    }) as unknown as typeof fetch;

    await expect(reachableUrl(["http://10.0.0.2:18790"])).rejects.toThrow(
      GATEWAY_UNREACHABLE,
    );
  });
});
