import { describe, expect, it } from "bun:test";

import { isAllowedGatewayUrl, isLocalNetworkUrl } from "./localAddress";

describe("isLocalNetworkUrl", () => {
  it("accepts loopback, private and link-local addresses", () => {
    for (const url of [
      "http://localhost:18790",
      "http://127.0.0.1:18790",
      "http://10.0.2.2:18790",
      "http://172.16.4.1",
      "http://172.31.255.255",
      "http://192.168.77.20:18790",
      "http://169.254.10.10",
      "http://100.101.102.103",
      "http://[::1]:18790",
      "http://[fd12:3456::1]",
      "http://[fe80::1]",
    ]) {
      expect(isLocalNetworkUrl(url)).toBe(true);
    }
  });

  it("accepts local host names", () => {
    for (const url of [
      "http://beacon-box:18790",
      "http://beacon.local:18790",
      "http://desk.lan",
      "http://nas.home.arpa",
      "http://keyed.test:18790",
    ]) {
      expect(isLocalNetworkUrl(url)).toBe(true);
    }
  });

  it("refuses public addresses and names", () => {
    for (const url of [
      "http://8.8.8.8",
      "http://172.32.0.1",
      "http://192.169.0.1",
      "http://100.128.0.1",
      "http://[2001:db8::1]",
      "http://gateway.example.com",
      "http://local.example.com",
      "not a url",
    ]) {
      expect(isLocalNetworkUrl(url)).toBe(false);
    }
  });
});

describe("isAllowedGatewayUrl", () => {
  it("allows https anywhere", () => {
    expect(isAllowedGatewayUrl("https://gateway.example.com")).toBe(true);
  });

  it("allows plain http only on the local network", () => {
    expect(isAllowedGatewayUrl("http://192.168.77.20:18790")).toBe(true);
    expect(isAllowedGatewayUrl("http://gateway.example.com")).toBe(false);
  });

  it("refuses other schemes", () => {
    expect(isAllowedGatewayUrl("ftp://192.168.77.20")).toBe(false);
  });
});
