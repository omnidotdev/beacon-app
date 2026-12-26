// Which gateway addresses the native app reaches over plain http. A gateway on
// the user's own network is plain http at a private address or a local name,
// and Android cannot limit cleartext to address ranges, so the app does it

/**
 * Local-network name suffixes: mDNS, common home-router domains, and the
 * reserved names that never resolve on the public internet
 */
const LOCAL_SUFFIXES = [
  ".local",
  ".lan",
  ".home.arpa",
  ".internal",
  ".localhost",
  ".test",
];

const parseIpv4 = (host: string): [number, number] | null => {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) =>
    /^\d{1,3}$/.test(part) ? Number(part) : Number.NaN,
  );
  const [a, b] = octets;
  if (a === undefined || b === undefined) return null;
  return octets.every((o) => o >= 0 && o <= 255) ? [a, b] : null;
};

const isPrivateIpv4 = ([a, b]: [number, number]): boolean =>
  a === 10 ||
  a === 127 ||
  (a === 172 && b >= 16 && b <= 31) ||
  (a === 192 && b === 168) ||
  (a === 169 && b === 254) ||
  // Carrier-grade NAT range, used by private mesh networks
  (a === 100 && b >= 64 && b <= 127);

const isPrivateIpv6 = (ip: string): boolean =>
  ip === "::1" ||
  ip.startsWith("fc") ||
  ip.startsWith("fd") ||
  /^fe[89ab]/.test(ip);

/**
 * Whether `url` points at the user's own machine or local network: loopback,
 * a private or link-local address, a single-label host name, or a local
 * domain such as `beacon.local`
 */
export function isLocalNetworkUrl(url: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }

  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return isPrivateIpv6(hostname.slice(1, -1));
  }

  const ipv4 = parseIpv4(hostname);
  if (ipv4) return isPrivateIpv4(ipv4);

  if (hostname === "localhost" || !hostname.includes(".")) return true;

  return LOCAL_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

/** Shown when a plain http address is not on the local network */
export const PLAIN_HTTP_REFUSED =
  "Use an https:// address for a gateway outside your local network.";

/**
 * Whether the app may reach `url`: https anywhere, and plain http only on the
 * local network, so a gateway key or chat never crosses the internet in the
 * clear
 */
export function isAllowedGatewayUrl(url: string): boolean {
  if (url.startsWith("https://")) return true;
  return url.startsWith("http://") && isLocalNetworkUrl(url);
}
