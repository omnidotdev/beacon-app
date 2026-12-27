// Gateway discovery using mDNS (native) or manual configuration (web)
//
// On native platforms, uses Tauri to browse for _beacon-gateway._tcp services
// On web, relies on manual URL configuration or saved gateway addresses
// On cloud deployment (beacon.omni.dev), auto-connects to Omni's hosted gateway

import { getCloudGatewayUrl, isCloudDeployment } from "../api";
import { isNative } from "../platform";
import {
  cachedGatewayKey,
  forgetGatewayKey,
  forgetRefusedGatewayKey,
  GatewayKeyRequiredError,
  loadGatewayKey,
  setGatewayKeyAsideForRun,
} from "./gatewayKey";
import { isAllowedGatewayUrl, PLAIN_HTTP_REFUSED } from "./localAddress";

export interface DiscoveredGateway {
  // Unique identifier for this gateway
  id: string;

  // Gateway's device ID
  deviceId: string;

  // Human-readable name (from mDNS instance name)
  name: string;

  // Connection URL (e.g., "http://192.168.1.100:18790")
  url: string;

  // Gateway version
  version: string;

  // Active persona
  persona: string;

  // Whether voice is supported
  voiceSupported: boolean;

  // Whether TLS is enabled
  tls: boolean;

  // Discovery method
  source: "mdns" | "manual" | "saved";

  // When this gateway was discovered/saved
  discoveredAt: Date;
}

export type ConnectionState =
  | { status: "disconnected" }
  | { status: "discovering" }
  | { status: "connecting"; gateway: DiscoveredGateway }
  | { status: "connected"; gateway: DiscoveredGateway }
  | {
      status: "error";
      message: string;
      gateway?: DiscoveredGateway;
      /** `key_required`: the gateway needs its API key (missing or wrong) */
      code?: "key_required";
      /** The gateway's address, so the app can ask for its key */
      url?: string;
    };

// Storage keys
const SAVED_GATEWAYS_KEY = "beacon_saved_gateways";
const LAST_GATEWAY_KEY = "beacon_last_gateway";

/**
 * Gateway discovery manager
 */
class GatewayDiscovery {
  private connectionState: ConnectionState = { status: "disconnected" };
  private listeners: Set<(state: ConnectionState) => void> = new Set();
  // The user dismissed a gateway's request for its key (Skip for now): the
  // gateway's address, or null when skipped while discovering, which covers
  // only the first gateway that then asks
  private keyPromptDismissed: { url: string | null } | null = null;
  private discoveredGateways: Map<string, DiscoveredGateway> = new Map();
  private mdnsBrowser: MdnsBrowser | null = null;
  // The user disconnected on purpose, so nothing reconnects on its own
  private userDisconnected = false;
  // A reconnect in flight, shared by everything that asks for one
  private reconnecting: Promise<void> | null = null;
  private reconnectTriggersWired = false;

  /**
   * Get current connection state
   */
  getState(): ConnectionState {
    return this.connectionState;
  }

  /**
   * Subscribe to state changes
   */
  subscribe(callback: (state: ConnectionState) => void): () => void {
    this.listeners.add(callback);
    callback(this.connectionState);
    return () => this.listeners.delete(callback);
  }

  /**
   * Call `callback` when a gateway asks for its key: at once if one is asking
   * now, then each time one newly asks. A gateway the user dismissed (Skip
   * for now in Setup) does not count until a connect succeeds, a connect
   * fails for another reason, or the app disconnects
   */
  onKeyRequired(callback: (url: string | undefined) => void): () => void {
    // The gateway asking when last called back about, while it still asks
    let asking: { url: string | undefined } | null = null;
    const listener = (state: ConnectionState) => {
      if (!asksForKey(state)) {
        asking = null;
        return;
      }
      // A different gateway asking is a new request
      const isNew = asking === null || asking.url !== state.url;
      if (isNew && !this.isKeyPromptDismissed(state.url)) callback(state.url);
      asking = { url: state.url };
    };
    listener(this.connectionState);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * The user chose not to enter the key for the gateway being reached, so the
   * app stops sending them to Setup for it. Also covers a connect still in
   * flight, so a Skip during Setup's own probe holds when the probe returns
   */
  dismissKeyPrompt(): void {
    const state = this.connectionState;
    if (asksForKey(state)) {
      this.keyPromptDismissed = { url: state.url ?? null };
    } else if (state.status === "connecting") {
      this.keyPromptDismissed = { url: state.gateway.url };
    } else if (state.status === "discovering") {
      // Not yet known which gateway answers
      this.keyPromptDismissed = { url: null };
    }
  }

  private isKeyPromptDismissed(url: string | undefined): boolean {
    const dismissed = this.keyPromptDismissed;
    return (
      dismissed !== null && (dismissed.url === null || dismissed.url === url)
    );
  }

  /**
   * Start discovering gateways
   */
  async startDiscovery(): Promise<void> {
    this.setState({ status: "discovering" });

    // On cloud deployment, skip probe and connect immediately
    if (isCloudDeployment()) {
      const cloudGateway: DiscoveredGateway = {
        id: "cloud",
        deviceId: "cloud",
        name: "Omni Cloud Gateway",
        url: getCloudGatewayUrl(),
        version: "cloud",
        persona: "orin",
        voiceSupported: true,
        tls: true,
        source: "manual",
        discoveredAt: new Date(),
      };
      this.discoveredGateways.set(cloudGateway.id, cloudGateway);
      this.setState({ status: "connected", gateway: cloudGateway });
      return;
    }

    this.wireReconnectTriggers();

    // Load saved gateways first
    const saved = await loadSavedGateways();
    for (const gateway of saved) {
      this.discoveredGateways.set(gateway.id, gateway);
    }

    // Start mDNS discovery on native platforms
    if (isNative()) {
      this.mdnsBrowser = new MdnsBrowser((gateway) => {
        this.discoveredGateways.set(gateway.id, gateway);
        this.notifyListeners();
      });
      await this.mdnsBrowser.start();
    }

    // If we have a last-used gateway, try to connect to it
    const lastGateway = await getLastGateway();
    if (lastGateway) {
      await this.connectTo(lastGateway.url);
    } else {
      // Try localhost as fallback for development
      await this.tryLocalhostFallback();
    }
  }

  /**
   * Reach the gateway again after a connect failed, e.g. because the app
   * started in the background, where Android blocks its network, or the
   * gateway was briefly down. Tries the gateway last reached (else the local
   * fallback) and resolves once that settles. Does nothing while connected,
   * while a connect is already under way (it waits for that instead), after
   * the user disconnected, or while a gateway waits for its key
   */
  async reconnect(): Promise<void> {
    if (isCloudDeployment()) return;
    if (this.reconnecting) return this.reconnecting;

    const state = this.connectionState;
    if (state.status === "connecting" || state.status === "discovering") {
      return this.settled();
    }
    // The gateway the failed connect was trying, if it got that far
    const failedUrl = state.status === "error" ? state.gateway?.url : undefined;
    if (state.status === "connected" || asksForKey(state)) return;
    if (state.status === "disconnected" && this.userDisconnected) return;

    this.reconnecting = (async () => {
      const target = failedUrl ?? (await getLastGateway())?.url;
      if (target) {
        await this.connectTo(target);
      } else {
        await this.tryLocalhostFallback();
      }
    })().finally(() => {
      this.reconnecting = null;
    });
    return this.reconnecting;
  }

  /** Resolve once no connect is under way, or after `timeoutMs` */
  private settled(timeoutMs = 10_000): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve();
      };
      const listener = (state: ConnectionState) => {
        if (state.status !== "connecting" && state.status !== "discovering") {
          done();
        }
      };
      const timer = setTimeout(done, timeoutMs);
      this.listeners.add(listener);
    });
  }

  /**
   * Try again when the app returns to the foreground or the device comes
   * back online. Android blocks a backgrounded app's network, so a connect
   * made then fails, and nothing else would retry it
   */
  private wireReconnectTriggers(): void {
    if (this.reconnectTriggersWired) return;
    if (typeof window === "undefined" || !window.addEventListener) return;
    this.reconnectTriggersWired = true;

    const retry = () => {
      if (document.visibilityState !== "visible") return;
      this.reconnect().catch((error) => {
        console.warn("[discovery] Reconnect failed:", error);
      });
    };
    document.addEventListener("visibilitychange", retry);
    window.addEventListener("online", retry);
  }

  /**
   * Try connecting to localhost gateway as fallback
   */
  private async tryLocalhostFallback(): Promise<void> {
    const localhostUrls = ["http://localhost:18790", "http://127.0.0.1:18790"];

    for (const url of localhostUrls) {
      try {
        await loadGatewayKey(url);
        const gateway = await probeGateway(url);
        this.discoveredGateways.set(gateway.id, gateway);
        this.setState({ status: "connected", gateway });
        await setLastGateway(gateway);
        await saveGateway(gateway);
        return;
      } catch (error) {
        // A keyed gateway on this machine: ask for its key
        if (error instanceof GatewayKeyRequiredError) {
          this.setState(await connectError(error, url, ""));
          return;
        }
        // Otherwise continue to next URL
      }
    }

    // No gateway found, stay in disconnected state
    this.setState({ status: "disconnected" });
  }

  /**
   * Stop discovery
   */
  async stopDiscovery(): Promise<void> {
    if (this.mdnsBrowser) {
      await this.mdnsBrowser.stop();
      this.mdnsBrowser = null;
    }
  }

  /**
   * Get all discovered gateways
   */
  getGateways(): DiscoveredGateway[] {
    return Array.from(this.discoveredGateways.values());
  }

  /**
   * Connect to a specific gateway by URL
   */
  async connectTo(url: string): Promise<void> {
    this.userDisconnected = false;
    // Normalize URL
    const normalizedUrl = normalizeGatewayUrl(url);
    // A keyed gateway answers only with its key, so load it first
    await loadGatewayKey(normalizedUrl);

    // Check if we already know this gateway
    const known = this.knownGateway(normalizedUrl);
    let gateway = known;

    if (!gateway) {
      // Probe the gateway to get info
      try {
        gateway = await probeGateway(normalizedUrl, known);
        this.discoveredGateways.set(gateway.id, gateway);
      } catch (error) {
        this.setState(
          await connectError(
            error,
            normalizedUrl,
            "Failed to connect to gateway",
          ),
        );
        return;
      }
    }

    this.setState({ status: "connecting", gateway });

    // Try to verify the gateway is reachable
    try {
      await probeGateway(normalizedUrl, known);
      this.setState({ status: "connected", gateway });

      // Save as last used
      await setLastGateway(gateway);
      await saveGateway(gateway);
    } catch (error) {
      this.setState({
        ...(await connectError(error, normalizedUrl, "Gateway not reachable")),
        gateway,
      });
    }
  }

  /**
   * Disconnect from current gateway
   */
  disconnect(): void {
    this.userDisconnected = true;
    this.setState({ status: "disconnected" });
  }

  /**
   * Add a manual gateway
   */
  async addManualGateway(
    url: string,
    name?: string,
  ): Promise<DiscoveredGateway> {
    const normalizedUrl = normalizeGatewayUrl(url);
    await loadGatewayKey(normalizedUrl);
    const gateway = await probeGateway(
      normalizedUrl,
      this.knownGateway(normalizedUrl),
    );

    if (name) {
      gateway.name = name;
    }

    gateway.source = "manual";
    this.discoveredGateways.set(gateway.id, gateway);
    await saveGateway(gateway);

    return gateway;
  }

  /** The gateway already known (saved or discovered) at `url` */
  private knownGateway(url: string): DiscoveredGateway | undefined {
    return Array.from(this.discoveredGateways.values()).find(
      (g) => g.url === url,
    );
  }

  /**
   * Remove a saved gateway
   */
  async removeGateway(id: string): Promise<void> {
    this.discoveredGateways.delete(id);
    await removeSavedGateway(id);
  }

  /**
   * The gateway at `url` refused `refusedKey` (wrong, or changed since):
   * forget it and ask for the key again, which sends the app to Setup. A
   * late refusal of a key already replaced by a newer one changes nothing
   */
  async keyRefused(url: string, refusedKey: string): Promise<void> {
    if (cachedGatewayKey(url) !== refusedKey) return;
    // Drops the key from memory at once; ask for the key before waiting on
    // storage, so nothing in between falls back to the sign-in token
    const forgetting = forgetGatewayKey(url);
    this.setState(keyRequiredState(url));
    await forgetting;
  }

  private setState(state: ConnectionState): void {
    // A Skip made before it was known which gateway answers covers the first
    // gateway that asks, not every gateway after it
    if (
      asksForKey(state) &&
      this.keyPromptDismissed?.url === null &&
      state.url
    ) {
      this.keyPromptDismissed = { url: state.url };
    }
    // A dismissal lasts until a connect succeeds, fails for another reason,
    // or the app disconnects
    if (
      state.status === "connected" ||
      state.status === "disconnected" ||
      (state.status === "error" && !asksForKey(state))
    ) {
      this.keyPromptDismissed = null;
    }
    this.connectionState = state;
    this.notifyListeners();
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener(this.connectionState);
    }
  }
}

// === mDNS Browser (Native only) ===

class MdnsBrowser {
  private running = false;
  private unlisten: (() => void) | null = null;
  private onVisible: (() => void) | null = null;

  constructor(private onGatewayFound: (gateway: DiscoveredGateway) => void) {}

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;

    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const { listen } = await import("@tauri-apps/api/event");

      // Listen for discovered gateways
      this.unlisten = await listen<{
        device_id: string;
        name: string;
        host: string;
        port: number;
        version: string;
        persona: string;
        voice: boolean;
        tls: boolean;
      }>("mdns-gateway-found", (event) => {
        const data = event.payload;
        const protocol = data.tls ? "https" : "http";
        const url = `${protocol}://${data.host}:${data.port}`;

        this.onGatewayFound({
          id: data.device_id,
          deviceId: data.device_id,
          name: data.name,
          url,
          version: data.version,
          persona: data.persona,
          voiceSupported: data.voice,
          tls: data.tls,
          source: "mdns",
          discoveredAt: new Date(),
        });
      });

      // Start mDNS browsing
      await invoke("start_mdns_discovery");

      // Android blocks a backgrounded app's network, and the browse backs off
      // between queries, so search afresh on return rather than wait
      this.onVisible = () => {
        if (document.visibilityState !== "visible" || !this.running) return;
        invoke("stop_mdns_discovery")
          .then(() => invoke("start_mdns_discovery"))
          .catch((error) => {
            console.warn("[discovery] mDNS restart failed:", error);
          });
      };
      document.addEventListener("visibilitychange", this.onVisible);
    } catch (error) {
      console.warn("[discovery] mDNS not available:", error);
    }
  }

  async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;

    // Drop the listeners so a later browse does not stack more
    this.unlisten?.();
    this.unlisten = null;
    if (this.onVisible) {
      document.removeEventListener("visibilitychange", this.onVisible);
      this.onVisible = null;
    }

    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("stop_mdns_discovery");
    } catch {
      // Ignore errors on stop
    }
  }
}

// === Gateway probing ===

/**
 * Get the appropriate fetch URL for probing
 */
function getProbeUrl(gatewayUrl: string): string {
  return `${gatewayUrl}/api/pair/gateway`;
}

/**
 * Probe the gateway at `url`, sending its stored key only when the gateway
 * asks for one. A gateway that answers without a key has none, so a stored
 * key is not used there: it would otherwise replace the sign-in token and
 * change node registration. The key is removed from storage only when the
 * answer is the `known` gateway's own (a captive portal or another server
 * answering on the address must not wipe it); otherwise it is set aside for
 * this run
 */
async function probeGateway(
  url: string,
  known?: DiscoveredGateway,
): Promise<DiscoveredGateway> {
  // The app keeps plain http to the local network (see `localAddress`)
  if (isNative() && !isAllowedGatewayUrl(url)) {
    throw new Error(PLAIN_HTTP_REFUSED);
  }

  const probe = (key: string | null) =>
    fetch(getProbeUrl(url), {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...(key && { Authorization: `Bearer ${key}` }),
      },
    });

  const key = cachedGatewayKey(url);
  let sentKey: string | null = null;
  let response = await probe(null);
  if (response.status === 401 && key) {
    sentKey = key;
    response = await probe(key);
  }

  // A keyed gateway refuses a request without its key, or with a wrong one
  if (response.status === 401) {
    throw new GatewayKeyRequiredError(sentKey);
  }

  if (!response.ok) {
    throw new Error(`Gateway returned ${response.status}`);
  }

  const data: Record<string, unknown> | null = await response
    .json()
    .catch(() => null);
  const deviceId = data?.device_id;
  if (!data || typeof deviceId !== "string") {
    throw new Error("Not a Beacon gateway");
  }

  // Answered without the key: this gateway has none
  if (key && !sentKey) {
    if (known?.deviceId === deviceId) {
      await forgetRefusedGatewayKey(url, key);
    } else if (cachedGatewayKey(url) === key) {
      setGatewayKeyAsideForRun(url);
    }
  }

  return {
    id: deviceId,
    deviceId,
    name: typeof data.name === "string" ? data.name : "Beacon Gateway",
    url,
    version: typeof data.version === "string" ? data.version : "unknown",
    persona: typeof data.persona === "string" ? data.persona : "unknown",
    voiceSupported: typeof data.voice === "boolean" ? data.voice : true,
    tls: url.startsWith("https"),
    source: "manual",
    discoveredAt: new Date(),
  };
}

/**
 * The error state for a failed connect to `url`. A gateway that refused the
 * key the probe sent forgets it (it was wrong or has changed), so the app asks
 * for it again. With no key sent (none stored, or a keychain that did not
 * answer), nothing is forgotten
 */
async function connectError(
  error: unknown,
  url: string,
  prefix: string,
): Promise<Extract<ConnectionState, { status: "error" }>> {
  if (error instanceof GatewayKeyRequiredError) {
    // Only the key this probe sent, and only while it is still the stored
    // one: a key saved while the probe was in flight stays
    await forgetRefusedGatewayKey(url, error.sentKey);
    return keyRequiredState(url);
  }
  return { status: "error", message: `${prefix}: ${error}` };
}

/** Whether `state` is a gateway asking for its key */
function asksForKey(
  state: ConnectionState,
): state is Extract<ConnectionState, { status: "error" }> {
  return state.status === "error" && state.code === "key_required";
}

function keyRequiredState(
  url: string,
): Extract<ConnectionState, { status: "error" }> {
  return {
    status: "error",
    message: new GatewayKeyRequiredError().message,
    code: "key_required",
    url,
  };
}

// === URL helpers ===

export function normalizeGatewayUrl(url: string): string {
  let normalized = url.trim();

  // Add protocol if missing
  if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
    normalized = `http://${normalized}`;
  }

  // Remove trailing slash
  if (normalized.endsWith("/")) {
    normalized = normalized.slice(0, -1);
  }

  return normalized;
}

// === Storage helpers ===

async function loadSavedGateways(): Promise<DiscoveredGateway[]> {
  try {
    const stored = localStorage.getItem(SAVED_GATEWAYS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      return parsed.map((g: DiscoveredGateway) => ({
        ...g,
        source: "saved" as const,
        discoveredAt: new Date(g.discoveredAt),
      }));
    }
  } catch {
    // Ignore parse errors
  }
  return [];
}

async function saveGateway(gateway: DiscoveredGateway): Promise<void> {
  const existing = await loadSavedGateways();
  const filtered = existing.filter((g) => g.id !== gateway.id);
  filtered.push({ ...gateway, source: "saved" });
  localStorage.setItem(SAVED_GATEWAYS_KEY, JSON.stringify(filtered));
}

async function removeSavedGateway(id: string): Promise<void> {
  const existing = await loadSavedGateways();
  const filtered = existing.filter((g) => g.id !== id);
  localStorage.setItem(SAVED_GATEWAYS_KEY, JSON.stringify(filtered));
}

async function getLastGateway(): Promise<DiscoveredGateway | null> {
  try {
    const stored = localStorage.getItem(LAST_GATEWAY_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      return {
        ...parsed,
        discoveredAt: new Date(parsed.discoveredAt),
      };
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

/** Whether a gateway was connected before, so the app can reopen it */
export function hasLastGateway(): boolean {
  try {
    return localStorage.getItem(LAST_GATEWAY_KEY) !== null;
  } catch {
    return false;
  }
}

async function setLastGateway(gateway: DiscoveredGateway): Promise<void> {
  localStorage.setItem(LAST_GATEWAY_KEY, JSON.stringify(gateway));
}

// Singleton instance
let discoveryInstance: GatewayDiscovery | null = null;

export function getGatewayDiscovery(): GatewayDiscovery {
  if (!discoveryInstance) {
    discoveryInstance = new GatewayDiscovery();
  }
  return discoveryInstance;
}
