// Node registration service for the beacon-gateway
//
// Connects this device as a node to the gateway's node registry,
// exposing device capabilities (camera, location, etc.) for remote invocation

import { getPlatform } from "@/lib/platform";

import { executeCommand, getSupportedCommands } from "./commands";
import type { DeviceIdentity } from "./identity";
import { loadOrCreateIdentity } from "./identity";

// WS message types matching the gateway node protocol

type NodeRegisterMessage = {
  type: "register";
  device_id: string;
  display_name: string;
  platform: string;
  device_family: string;
  caps: string[];
  commands: string[];
};

type InvokeResponseMessage = {
  type: "invoke_response";
  // The gateway matches the response to its invocation by this
  correlation_id: string;
  ok: boolean;
  payload: unknown;
  error: string | null;
};

type GatewayInvokeMessage = {
  type: "invoke";
  correlation_id: string;
  command: string;
  params: Record<string, unknown>;
};

type GatewayRegisteredMessage = {
  type: "registered";
  node_id: string;
};

type GatewayErrorMessage = {
  type: "error";
  code: string;
  message: string;
};

type GatewayMessage =
  | GatewayInvokeMessage
  | GatewayRegisteredMessage
  | GatewayErrorMessage;

// The gateway refuses a node when it holds as many as it takes
const TOO_MANY_NODES = "too_many_nodes";
// The code a keyed gateway refuses its key with
const AUTH_REQUIRED = "auth_required";

/** Determine device capabilities based on platform */
function getDeviceCapabilities(): string[] {
  const platform = getPlatform();

  if (platform === "mobile") {
    return ["camera", "location"];
  }

  if (platform === "desktop") {
    return ["audio", "display"];
  }

  return [];
}

/** Determine device family from user agent */
function getDeviceFamily(): string {
  const platform = getPlatform();

  if (platform === "mobile") {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("ipad")) return "tablet";
    return "phone";
  }

  if (platform === "desktop") {
    return "laptop";
  }

  return "unknown";
}

/** Detect OS-level platform string for the register message */
function detectOsPlatform(): string {
  if (typeof window === "undefined") return "unknown";

  const ua = navigator.userAgent.toLowerCase();

  if (ua.includes("android")) return "android";
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (ua.includes("mac")) return "darwin";
  if (ua.includes("linux")) return "linux";
  if (ua.includes("win")) return "windows";

  return "unknown";
}

type NodeRegistrationConfig = {
  // Gateway base URL (e.g. "http://localhost:18790")
  gatewayUrl: string;
  // Reconnect delay in ms (multiplied by the attempt number)
  reconnectDelay?: number;
  // Maximum reconnect attempts before giving up
  maxReconnectAttempts?: number;
  // Default device display name
  defaultDeviceName?: string;
  // A keyed gateway's API key, sent as the socket's first frame (never in
  // the URL) since the app's sockets cannot set an upgrade header
  apiKey?: string | null;
  // The gateway refused `apiKey`
  onKeyRefused?: (refusedKey: string) => void;
};

/**
 * Manage node registration with the beacon-gateway
 *
 * Connects via WebSocket to the gateway's /ws/node endpoint and
 * registers this device's capabilities. Handles invoke requests
 * by dispatching to local Tauri plugin APIs
 */
class NodeRegistrationService {
  private ws: WebSocket | null = null;
  private nodeId: string | null = null;
  private identity: DeviceIdentity | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  // The gateway refused this node for being full, so reconnecting would
  // only be refused again until the next manual connect
  private refused = false;

  private readonly gatewayUrl: string;
  private readonly reconnectDelay: number;
  private readonly maxReconnectAttempts: number;
  private readonly defaultDeviceName: string;
  private readonly apiKey: string | null;
  private readonly onKeyRefused?: (refusedKey: string) => void;

  constructor(config: NodeRegistrationConfig) {
    this.gatewayUrl = config.gatewayUrl;
    this.reconnectDelay = config.reconnectDelay ?? 2000;
    this.maxReconnectAttempts = config.maxReconnectAttempts ?? 10;
    this.defaultDeviceName = config.defaultDeviceName ?? "Beacon Device";
    this.apiKey = config.apiKey ?? null;
    this.onKeyRefused = config.onKeyRefused;
  }

  /** Start the node registration connection */
  async start(): Promise<void> {
    this.stopped = false;
    this.refused = false;
    this.identity = await loadOrCreateIdentity(this.defaultDeviceName);
    this.connect();
  }

  /** Stop the node registration and close the connection */
  stop(): void {
    this.stopped = true;
    this.clearReconnectTimer();

    if (this.ws) {
      // Remove handlers before closing to avoid reconnect
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }

    this.nodeId = null;
    this.reconnectAttempts = 0;
    console.log("[node] Registration stopped");
  }

  /** Check if currently connected and registered */
  isRegistered(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.nodeId !== null;
  }

  /** Get the assigned node ID (null if not registered) */
  getNodeId(): string | null {
    return this.nodeId;
  }

  private connect(): void {
    if (this.stopped) return;

    // Build the WS URL from the gateway base URL
    const protocol = this.gatewayUrl.startsWith("https") ? "wss" : "ws";
    const host = this.gatewayUrl.replace(/^https?:\/\//, "");
    const wsUrl = `${protocol}://${host}/ws/node`;

    console.log("[node] Connecting to gateway node endpoint:", wsUrl);

    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      // Backoff resets once the gateway accepts the node, not on open: a
      // full gateway opens the socket and then refuses the registration
      console.log("[node] WebSocket connected, sending registration");
      if (this.apiKey) {
        this.ws?.send(JSON.stringify({ type: "auth", token: this.apiKey }));
      }
      this.sendRegistration();
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as GatewayMessage;
        this.handleMessage(msg);
      } catch (err) {
        console.error("[node] Failed to parse message:", err);
      }
    };

    this.ws.onerror = (error) => {
      console.error("[node] WebSocket error:", error);
    };

    this.ws.onclose = () => {
      console.log("[node] WebSocket disconnected");
      this.ws = null;
      this.nodeId = null;
      this.scheduleReconnect();
    };
  }

  private sendRegistration(): void {
    if (!this.identity || this.ws?.readyState !== WebSocket.OPEN) return;

    const message: NodeRegisterMessage = {
      type: "register",
      device_id: this.identity.deviceId,
      display_name: this.identity.name,
      platform: detectOsPlatform(),
      device_family: getDeviceFamily(),
      caps: getDeviceCapabilities(),
      commands: getSupportedCommands(),
    };

    this.ws.send(JSON.stringify(message));
    console.log("[node] Registration sent with caps:", message.caps);
  }

  private handleMessage(msg: GatewayMessage): void {
    // Handle registration confirmation
    if ("type" in msg && msg.type === "registered") {
      const registered = msg as GatewayRegisteredMessage;
      this.nodeId = registered.node_id;
      this.reconnectAttempts = 0;
      console.log("[node] Registered as node:", this.nodeId);
      return;
    }

    // A full gateway refuses the node and closes the socket
    if ("type" in msg && msg.type === "error") {
      const error = msg as GatewayErrorMessage;
      if (error.code === TOO_MANY_NODES) {
        this.refused = true;
        console.warn("[node] Gateway refused this node:", error.message);
      }
      // A keyed gateway refused the key: retrying with it cannot help
      if (error.code === AUTH_REQUIRED && this.apiKey) {
        this.refused = true;
        console.warn("[node] Gateway refused its API key");
        this.onKeyRefused?.(this.apiKey);
      }
      return;
    }

    // Handle invoke requests
    if ("type" in msg && msg.type === "invoke") {
      this.handleInvoke(msg as GatewayInvokeMessage);
    }
  }

  private async handleInvoke(msg: GatewayInvokeMessage): Promise<void> {
    console.log("[node] Invoke request:", msg.command);

    const result = await executeCommand(msg.command, msg.params);

    const response: InvokeResponseMessage = {
      type: "invoke_response",
      correlation_id: msg.correlation_id,
      ok: result.ok,
      payload: result.payload,
      error: result.error,
    };

    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(response));
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;

    if (this.refused) {
      console.warn("[node] Not reconnecting until the next connect");
      return;
    }

    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.warn("[node] Max reconnect attempts reached, giving up");
      return;
    }

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * this.reconnectAttempts;

    console.log(
      `[node] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts})`,
    );

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}

export { NodeRegistrationService };
