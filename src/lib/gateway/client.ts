// Unified gateway client for all platforms
//
// Replaces the separate HTTP and IPC clients with a single client
// that connects to the beacon-gateway over HTTP/WebSocket

import { getCloudGatewayUrl, isCloudDeployment } from "../api";
import type {
  ApiClient,
  ConfigureProviderParams,
  ConfigureProviderResponse,
  Conversation,
  GatewayFeature,
  InstallPersonaParams,
  InstallSkillParams,
  MarketplacePersona,
  MarketplacePersonaListResponse,
  Message,
  OutgoingAttachments,
  PersonaInfo,
  PersonaListResponse,
  ProvidersResponse,
  ProviderType,
  PushedMessageListener,
  ReplyHandlers,
  SavedChat,
  SavedMessage,
  SearchPersonasParams,
  SearchSkillsParams,
  SendOptions,
  Skill,
  SkillListResponse,
  SystemStatus,
  VoiceApi,
  VoiceState,
  VoiceTranscriptResult,
} from "../api/types";
import { readJwtClaims } from "../auth/jwtClaims";
import { isNative } from "../platform";
import {
  CONNECTION_LOST_MESSAGE,
  GATEWAY_UNREACHABLE_MESSAGE,
} from "./chatErrorCode";
import {
  type ConnectionState,
  type DiscoveredGateway,
  getGatewayDiscovery,
} from "./discovery";
import { cachedGatewayKey, GatewayKeyRequiredError } from "./gatewayKey";
import { type DeviceIdentity, loadOrCreateIdentity } from "./identity";
import { NodeRegistrationService } from "./node";

/** How long a reply cut off by a lost connection is tried for before failing */
const RESUME_WINDOW_MS = 60_000;

/** Longest pause between two tries at picking a reply up again */
const RESUME_MAX_DELAY_MS = 5_000;

/**
 * Time away after which an open socket is no longer trusted. A phone cuts a
 * backgrounded app's connection without telling it
 */
const STALE_AFTER_MS = 5_000;

const isHidden = () =>
  typeof document !== "undefined" && document.visibilityState === "hidden";

// WebSocket message types (matching gateway)
interface WsIncoming {
  type: "chat" | "resume" | "stop" | "ping" | "auth";
  token?: string | null;
  content?: string;
  persona_id?: string;
  model_override?: string;
  images?: { media_type: string; data: string; name?: string }[];
  documents?: OutgoingAttachments["documents"];
  attachment_receipt?: string;
  /** Names the reply, so it can be picked up after a lost connection */
  turn_id?: string;
  /** Send the reply as it is written */
  live?: boolean;
  /** The reply this one replaces */
  replaces?: string;
}

interface WsOutgoing {
  type:
    | "chat_chunk"
    | "chat_restart"
    | "chat_complete"
    | "error"
    | "pong"
    | "connected"
    | "tool_start"
    | "tool_result"
    | "pushed";
  content?: string;
  // The conversation whose history holds a pushed result, null when none
  conversation_id?: string | null;
  message_id?: string;
  code?: string;
  message?: string;
  session_id?: string;
  features?: string[];
  // Tool event fields
  tool_id?: string;
  name?: string;
  invocation?: string;
  output?: string;
  is_error?: boolean;
}

interface GatewayClientConfig {
  // Default device name for new identities
  defaultDeviceName?: string;

  // WebSocket reconnection settings
  reconnectDelay?: number;
  maxReconnectAttempts?: number;
}

/** A reply being waited for */
interface PendingReply extends ReplyHandlers {
  conversationId: string;
  turnId: string;
  /** What asks a new connection for this reply */
  request: WsIncoming;
  /** The connection it was last asked for on, which brings it once */
  askedOn?: WebSocket | null;
  /** The user stopped it, which a new connection is told too */
  stopped?: boolean;
}

/**
 * Create a gateway client that connects to the beacon-gateway
 */
export function createGatewayClient(
  config: GatewayClientConfig = {},
): ApiClient & GatewayClientExtensions {
  const {
    defaultDeviceName = "Beacon App",
    reconnectDelay = 1000,
    maxReconnectAttempts = 5,
  } = config;

  let identity: DeviceIdentity | null = null;
  let gateway: DiscoveredGateway | null = null;
  let sessionId: string | null = null;
  let accessToken: string | null = null;
  let tokenRefresher: (() => Promise<string | null>) | null = null;
  let ws: WebSocket | null = null;
  let reconnectAttempts = 0;
  let wsAuthenticated = false;
  // The current chat socket opened, so the gateway was reached
  let socketReached = false;
  // The gateway key the open chat socket sent, if any, so only a refusal of
  // a key that was actually sent forgets it
  let socketKey: string | null = null;
  // The self-hosted gateways that refused their key, each until a new key is
  // stored or a connect to it succeeds: no socket or sign-in retry is tried
  // there meanwhile, since such a gateway answers only its key
  const keyRefusedBy = new Set<string>();
  let streamingContent = "";
  // Listeners for results the gateway delivers on its own (scheduled runs)
  const pushedListeners = new Set<PushedMessageListener>();
  // What the connected gateway said it can do
  let features: readonly string[] = [];
  const featureListeners = new Set<() => void>();
  // Resolvers for code awaiting the gateway auth handshake result
  let authWaiters: ((ok: boolean) => void)[] = [];
  // A conversation the gateway refused to open (for example over the plan's
  // conversation cap), kept so the next send reports why instead of retrying
  let refusedSession: {
    sessionId: string;
    message: string;
    code: string;
  } | null = null;
  let nodeService: NodeRegistrationService | null = null;
  // Replies being waited for. Each outlives its socket: the gateway keeps
  // working on it, and it is asked for again on the next one
  const messageCallbacks = new Map<string, PendingReply>();
  let resumingReplies: Promise<void> | null = null;

  // Node registration for native platforms only
  function startNodeRegistration(gatewayUrl: string): void {
    if (!isNative()) return;

    stopNodeRegistration();

    // A keyed gateway takes its key as the node socket's first frame
    nodeService = new NodeRegistrationService({
      gatewayUrl,
      defaultDeviceName,
      apiKey: cachedGatewayKey(gatewayUrl),
      onKeyRefused: (refusedKey) =>
        void getGatewayDiscovery().keyRefused(gatewayUrl, refusedKey),
    });
    nodeService.start();
    console.log("[gateway] Node registration started");
  }

  function stopNodeRegistration(): void {
    if (nodeService) {
      nodeService.stop();
      nodeService = null;
      console.log("[gateway] Node registration stopped");
    }
  }

  // Discovery integration
  const discovery = getGatewayDiscovery();
  discovery.subscribe((state) => {
    if (state.status === "connected") {
      gateway = state.gateway;
      keyRefusedBy.delete(state.gateway.url);
      startNodeRegistration(state.gateway.url);
      void resumeReplies();
    } else if (state.status === "disconnected") {
      gateway = null;
      disconnectWebSocket();
      stopNodeRegistration();
    } else if (
      state.status === "error" &&
      state.code === "key_required" &&
      state.url
    ) {
      // Wherever the refusal was seen (a request, the node socket, a
      // connect), the chat must not fall back to the sign-in token
      keyRefusedBy.add(state.url);
    }
  });

  // Auto-start discovery when client is created
  discovery.startDiscovery();

  /**
   * Whether a gateway is there to talk to, trying again when the last connect
   * failed (e.g. the app started in the background, where Android blocks
   * its network), so a send or request never goes to no gateway at all
   */
  async function ensureGateway(): Promise<boolean> {
    if (isCloudDeployment() || gateway) return true;
    await discovery.reconnect();
    return gateway !== null;
  }

  function getBaseUrl(): string {
    // On cloud deployment, call the gateway directly
    if (isCloudDeployment()) {
      return getCloudGatewayUrl();
    }

    if (!gateway) {
      throw new Error("Not connected to a gateway");
    }
    return gateway.url;
  }

  /**
   * The key of the self-hosted gateway this client talks to, if it has one.
   * A keyed gateway answers only its key, so it replaces the sign-in token
   */
  function gatewayKey(): string | null {
    const url = selfHostedUrl();
    return url ? cachedGatewayKey(url) : null;
  }

  /** The self-hosted gateway this client talks to, if any */
  function selfHostedUrl(): string | null {
    if (isCloudDeployment() || !gateway) return null;
    return gateway.url;
  }

  /**
   * The keyed gateway refused `refusedKey`: forget it and ask for it again,
   * unless a newer key replaced it meanwhile
   */
  async function forgetRefusedKey(refusedKey: string): Promise<void> {
    const url = selfHostedUrl();
    if (!url) return;
    keyRefusedBy.add(url);
    await getGatewayDiscovery().keyRefused(url, refusedKey);
  }

  /** Whether the gateway refused its key and no new one is stored yet */
  function awaitingNewKey(): boolean {
    const url = selfHostedUrl();
    return url !== null && keyRefusedBy.has(url) && !gatewayKey();
  }

  /**
   * Why a chat send could not authenticate: a keyed gateway that refused its
   * key needs the key, not a new sign-in
   */
  function authFailure(conversationId: string): [string, string?] {
    if (awaitingNewKey()) {
      return [new GatewayKeyRequiredError().message, "auth_required"];
    }
    if (
      refusedSession?.sessionId === conversationId &&
      refusedSession.code === "auth_required"
    ) {
      return [refusedSession.message, refusedSession.code];
    }
    // A self-hosted gateway that never answered, or one this app has no
    // sign-in for, needs reaching, not a new sign-in
    if (!isCloudDeployment() && (!socketReached || !accessToken)) {
      return [GATEWAY_UNREACHABLE_MESSAGE, "gateway_unreachable"];
    }
    return ["Authentication failed. Please sign in again."];
  }

  async function ensureIdentity(): Promise<DeviceIdentity> {
    if (!identity) {
      identity = await loadOrCreateIdentity(defaultDeviceName);
    }
    return identity;
  }

  /** Call the registered token refresher and update the stored token */
  async function refreshAccessToken(): Promise<string | null> {
    if (!tokenRefresher) return accessToken;
    try {
      const fresh = await tokenRefresher();
      if (fresh) {
        accessToken = fresh;
      } else {
        // Refresher returned null — clear expired token rather than reusing it
        accessToken = null;
      }
      return accessToken;
    } catch (err) {
      console.error("[gateway] Token refresh failed:", err);
      accessToken = null;
      return null;
    }
  }

  async function fetchWithAuth<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> {
    const id = await ensureIdentity();
    if (!(await ensureGateway())) {
      throw new Error(GATEWAY_UNREACHABLE_MESSAGE);
    }
    const url = `${getBaseUrl()}${path}`;

    const headers = new Headers(options.headers);
    headers.set("Content-Type", "application/json");
    headers.set("X-Device-ID", id.deviceId);

    // Add session ID if we have one
    if (sessionId) {
      headers.set("X-Session-ID", sessionId);
    }

    // A keyed gateway's key, otherwise the JWT access token for
    // authenticated endpoints (BYOK, etc)
    const key = gatewayKey();
    const bearer = key ?? accessToken;
    if (bearer) {
      headers.set("Authorization", `Bearer ${bearer}`);
    }

    let response = await fetch(url, {
      ...options,
      headers,
    });

    // A keyed gateway refused its key: a fresh sign-in token cannot help
    if (response.status === 401 && key) {
      await forgetRefusedKey(key);
      throw new GatewayKeyRequiredError();
    }

    // On 401, try refreshing the token and retry once
    if (response.status === 401 && tokenRefresher) {
      const fresh = await refreshAccessToken();
      if (fresh) {
        headers.set("Authorization", `Bearer ${fresh}`);
        response = await fetch(url, { ...options, headers });
      }
    }

    if (!response.ok) {
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("text/html")) {
        throw new Error(`Gateway unavailable (${response.status})`);
      }
      const error = await response.text();
      throw new Error(error || `Request failed: ${response.status}`);
    }

    return response.json();
  }

  function connectWebSocket(sid: string): void {
    // Already connected to this session
    if (ws?.readyState === WebSocket.OPEN && sessionId === sid) return;

    // The gateway takes only its key, which it refused: wait for a new one
    if (awaitingNewKey()) return;

    // No gateway reached yet: there is no address to open a socket to
    if (!isCloudDeployment() && !gateway) return;

    // A fresh attempt may succeed now (a conversation may have been deleted)
    refusedSession = null;

    // Another conversation's reply goes on without this app watching
    detachReplies((reply) => reply.conversationId !== sid);
    wsAuthenticated = false;

    // Close the old connection first
    if (ws) {
      settleAuth(false);
      // Remove handlers so the old onclose doesn't null our new ws
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.close();
      ws = null;
    }

    sessionId = sid;

    let wsUrl: string;
    if (isCloudDeployment()) {
      // Connect directly to gateway — Nitro HTTP proxy doesn't support
      // WebSocket upgrade, so bypass it for WS connections
      wsUrl = `wss://gateway.beacon.omni.dev/ws/chat/${sessionId}`;
    } else {
      const protocol = gateway?.tls ? "wss" : "ws";
      const host = gateway?.url.replace(/^https?:\/\//, "");
      wsUrl = `${protocol}://${host}/ws/chat/${sessionId}`;
    }

    ws = new WebSocket(wsUrl);
    const socket = ws;
    socketReached = false;

    ws.onopen = () => {
      console.log("[gateway] WebSocket connected");
      socketReached = true;
      // The access token (or a keyed gateway's key) goes in the first
      // frame, never in the URL (URLs land in proxy and server logs). Sent
      // even without a token, so the gateway does not wait for one
      socketKey = gatewayKey();
      socket.send(
        JSON.stringify({
          type: "auth",
          token: socketKey ?? accessToken ?? null,
        }),
      );
      // Don't reset reconnectAttempts here — wait for the "connected"
      // message which confirms the gateway accepted our auth. Otherwise
      // a rejected-then-closed WS resets the counter and loops forever.
    };

    ws.onmessage = (event) => {
      try {
        const msg: WsOutgoing = JSON.parse(event.data);
        handleWsMessage(msg);
      } catch (e) {
        console.error("[gateway] Failed to parse WebSocket message:", e);
      }
    };

    ws.onerror = (error) => {
      console.error("[gateway] WebSocket error:", error);
    };

    ws.onclose = () => {
      console.log("[gateway] WebSocket disconnected");
      ws = null;
      wsAuthenticated = false;
      settleAuth(false);

      // A reply still being written is picked up again, not given up on
      if (messageCallbacks.size) {
        void resumeReplies();
        return;
      }

      // Attempt reconnection with a fresh token, unless the gateway refused
      // this conversation outright
      if (
        reconnectAttempts < maxReconnectAttempts &&
        sessionId &&
        refusedSession?.sessionId !== sessionId &&
        !awaitingNewKey()
      ) {
        const currentSessionId = sessionId;
        reconnectAttempts++;
        setTimeout(async () => {
          // A keyed gateway takes its key, so no sign-in token is needed
          const fresh = gatewayKey() ?? (await refreshAccessToken());
          // The cloud gateway takes no socket without a valid token; a
          // self-hosted one without a key needs neither
          if (!fresh && isCloudDeployment()) {
            console.warn(
              "[gateway] No valid token after refresh, stopping reconnect",
            );
            return;
          }
          connectWebSocket(currentSessionId);
        }, reconnectDelay * reconnectAttempts);
      }
    };
  }

  /** Tell code waiting on the auth handshake how it went */
  function settleAuth(ok: boolean): void {
    const waiters = authWaiters;
    authWaiters = [];
    for (const resolve of waiters) resolve(ok);
  }

  function failPendingCallbacks(reason: string, code?: string): void {
    settleAuth(false);
    const replies = [...messageCallbacks.values()];
    messageCallbacks.clear();
    // A reply cut off here is over, so none of it carries into the next one
    streamingContent = "";
    for (const reply of replies) reply.onError?.(reason, code);
  }

  /**
   * Stop watching the replies that match, leaving them to finish on the
   * gateway, where `resumeReply` finds them
   */
  function detachReplies(matches: (reply: PendingReply) => boolean): void {
    for (const [id, reply] of [...messageCallbacks]) {
      if (!matches(reply)) continue;
      messageCallbacks.delete(id);
      streamingContent = "";
      reply.onDetach?.();
    }
  }

  function closeSocket(): void {
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    ws.close();
    ws = null;
    wsAuthenticated = false;
  }

  function disconnectWebSocket(): void {
    settleAuth(false);
    detachReplies(() => true);
    if (ws) {
      ws.close();
      ws = null;
    }
    sessionId = null;
    wsAuthenticated = false;
  }

  /** Wait for the gateway auth handshake ("connected" or "error") */
  function waitForAuth(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), 10_000);
      authWaiters.push((ok) => {
        clearTimeout(timeout);
        resolve(ok);
      });
    });
  }

  /** Refresh token if missing or expired */
  async function ensureFreshToken(): Promise<void> {
    if (!tokenRefresher) return;
    let needsRefresh = !accessToken;
    if (!needsRefresh && accessToken) {
      const exp = readJwtClaims(accessToken)?.exp;
      needsRefresh = typeof exp !== "number" || exp * 1000 < Date.now();
    }
    if (needsRefresh) {
      await refreshAccessToken();
    }
  }

  /** Connect and wait for auth, retrying once with a fresh token on failure */
  async function connectWithAuth(sid: string): Promise<boolean> {
    if (awaitingNewKey()) return false;
    await ensureFreshToken();
    connectWebSocket(sid);
    // No socket to wait on (no gateway reached)
    if (!ws) return false;
    if (wsAuthenticated) return true;
    let ok = await waitForAuth();

    // Auth failed: refresh token and retry once, unless the gateway
    // refused its key (it takes no sign-in token)
    if (!ok && tokenRefresher && !awaitingNewKey()) {
      const fresh = await refreshAccessToken();
      if (fresh) {
        connectWebSocket(sid);
        if (!ws) return false;
        ok = await waitForAuth();
      }
    }
    return ok;
  }

  /**
   * Ask again for every reply its connection was lost for, on a new one.
   * Waits for the app to be on screen, since a phone gives a hidden one no
   * network, and gives up after a minute of trying
   */
  function resumeReplies(): Promise<void> {
    if (!messageCallbacks.size) return Promise.resolve();
    resumingReplies ??= (async () => {
      const deadline = Date.now() + RESUME_WINDOW_MS;
      for (let attempt = 1; !isHidden(); attempt++) {
        const [waiting] = messageCallbacks.values();
        if (!waiting) return;
        const { conversationId } = waiting;

        if (
          (await ensureGateway()) &&
          (await connectWithAuth(conversationId)) &&
          ws?.readyState === WebSocket.OPEN
        ) {
          // Finding the gateway again keeps an open connection, and asking
          // twice on one brings the whole reply twice
          const connection = ws;
          const lost = [...messageCallbacks.values()].filter(
            (reply) => reply.askedOn !== connection,
          );
          if (!lost.length) return;

          streamingContent = "";
          const asked = new Set<string>();
          for (const reply of lost) {
            reply.onRestart?.();
            reply.askedOn = connection;
            // One request serves every view of the same reply
            if (asked.has(reply.turnId)) continue;
            asked.add(reply.turnId);
            sendWsMessage(reply.request);
            if (reply.stopped) sendStop(reply.turnId);
          }
          return;
        }

        if (awaitingNewKey() || refusedSession?.sessionId === conversationId) {
          failPendingCallbacks(...authFailure(conversationId));
          return;
        }
        if (Date.now() >= deadline) {
          failPendingCallbacks(
            isCloudDeployment()
              ? CONNECTION_LOST_MESSAGE
              : GATEWAY_UNREACHABLE_MESSAGE,
            "gateway_unreachable",
          );
          return;
        }
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.min(reconnectDelay * attempt, RESUME_MAX_DELAY_MS),
          ),
        );
      }
    })().finally(() => {
      resumingReplies = null;
    });
    return resumingReplies;
  }

  /** Pick replies up again when the app is back on screen or online */
  function watchForReturn(): void {
    if (typeof window === "undefined" || !window.addEventListener) return;
    let hiddenAt: number | null = null;

    document.addEventListener("visibilitychange", () => {
      if (isHidden()) {
        hiddenAt ??= Date.now();
        return;
      }
      const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      reconnectAttempts = 0;
      if (away >= STALE_AFTER_MS && !resumingReplies) {
        const reopen = sessionId;
        closeSocket();
        if (!messageCallbacks.size && reopen) connectWebSocket(reopen);
      }
      if (!wsAuthenticated) void resumeReplies();
    });
    window.addEventListener("online", () => {
      if (!wsAuthenticated) void resumeReplies();
    });
  }
  watchForReturn();

  /** Get a socket ready for a conversation, or the reason there is none */
  async function readySocket(
    conversationId: string,
  ): Promise<[string, string?] | null> {
    // The gateway could not be reached, even after trying again
    if (!(await ensureGateway())) {
      return [GATEWAY_UNREACHABLE_MESSAGE, "gateway_unreachable"];
    }

    // Ensure WebSocket is connected to the right session
    if (sessionId !== conversationId || ws?.readyState !== WebSocket.OPEN) {
      const authOk = await connectWithAuth(conversationId);
      if (!authOk || ws?.readyState !== WebSocket.OPEN) {
        return authFailure(conversationId);
      }
    }

    // WS is open but gateway hasn't confirmed auth yet (e.g. pre-connect
    // or auto-reconnect raced ahead of the auth handshake)
    if (!wsAuthenticated) {
      let authOk = await waitForAuth();

      // Auth rejected on the existing connection: reconnect with fresh token
      if (!authOk) {
        authOk = await connectWithAuth(conversationId);
      }

      if (!authOk || ws?.readyState !== WebSocket.OPEN) {
        return authFailure(conversationId);
      }
    }

    // The gateway already refused this conversation on connect
    if (refusedSession?.sessionId === conversationId) {
      return [refusedSession.message, refusedSession.code];
    }
    return null;
  }

  function handleWsMessage(msg: WsOutgoing): void {
    // Handle different message types
    switch (msg.type) {
      case "connected":
        console.log("[gateway] Session connected:", msg.session_id);
        reconnectAttempts = 0;
        wsAuthenticated = true;
        features = msg.features ?? [];
        for (const listener of featureListeners) listener();
        for (const resolve of authWaiters) resolve(true);
        authWaiters = [];
        break;

      case "pushed":
        // A result the gateway delivered on its own (a scheduled run), even
        // during a reply: never part of it. It belongs to the conversation
        // the gateway kept it in, or else the one open
        if (msg.content) {
          for (const listener of pushedListeners) {
            listener(msg.content, msg.conversation_id ?? sessionId);
          }
        }
        break;

      case "chat_chunk":
        // Older gateways send a result delivered on their own as a chunk:
        // with no reply streaming, it is a message of its own, kept out of
        // the next reply
        if (messageCallbacks.size === 0) {
          if (msg.content) {
            for (const listener of pushedListeners) {
              listener(msg.content, sessionId);
            }
          }
          break;
        }
        if (msg.content) {
          streamingContent += msg.content;
        }
        for (const cb of messageCallbacks.values()) {
          cb.onToken?.(msg.content || "");
        }
        break;

      case "chat_restart":
        streamingContent = "";
        for (const cb of messageCallbacks.values()) cb.onTextRestart?.();
        break;

      case "chat_complete":
        // Complete the message with accumulated content
        for (const [key, cb] of messageCallbacks.entries()) {
          cb.onComplete?.({
            id: msg.message_id || key,
            role: "assistant",
            content: streamingContent,
            timestamp: Date.now(),
            gatewayId: msg.message_id,
          });
          messageCallbacks.delete(key);
        }
        streamingContent = "";
        break;

      case "error":
        // The gateway refused the key this socket sent: forget it, ask for
        // it again, and stop reconnecting with it (the refused session
        // blocks the reconnect). Without a key sent, `auth_required` is about
        // the sign-in token, which a reconnect refreshes
        if (msg.code === "auth_required" && socketKey && sessionId) {
          refusedSession = {
            sessionId,
            message: new GatewayKeyRequiredError().message,
            code: msg.code,
          };
          void forgetRefusedKey(socketKey);
        }
        // If auth waiters are pending, this is an auth rejection — resolve
        // them as failed instead of propagating to message callbacks
        if (authWaiters.length > 0) {
          for (const resolve of authWaiters) resolve(false);
          authWaiters = [];
        } else {
          if (messageCallbacks.size === 0 && msg.code && sessionId) {
            refusedSession = {
              sessionId,
              message: msg.message || "Unknown error",
              code: msg.code,
            };
          }
          for (const cb of messageCallbacks.values()) {
            cb.onError?.(msg.message || "Unknown error", msg.code);
          }
          messageCallbacks.clear();
        }
        streamingContent = "";
        break;

      case "pong":
        // Keepalive response
        break;

      case "tool_start":
        if (msg.tool_id && msg.name) {
          for (const cb of messageCallbacks.values()) {
            cb.onToolStart?.(msg.tool_id, msg.name);
          }
        }
        break;

      case "tool_result":
        if (msg.tool_id && msg.name) {
          for (const cb of messageCallbacks.values()) {
            cb.onToolResult?.(
              msg.tool_id,
              msg.name,
              msg.invocation ?? "",
              msg.output ?? "",
              msg.is_error ?? false,
            );
          }
        }
        break;
    }
  }

  function sendStop(turnId: string): void {
    sendWsMessage({ type: "stop", turn_id: turnId });
  }

  function sendWsMessage(msg: WsIncoming): void {
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  // === API Client Implementation ===

  const client: ApiClient & GatewayClientExtensions = {
    // Skills
    async listInstalledSkills(): Promise<SkillListResponse> {
      return fetchWithAuth("/api/skills");
    },

    async getSkill(skillId: string): Promise<Skill> {
      return fetchWithAuth(`/api/skills/${encodeURIComponent(skillId)}`);
    },

    async searchSkills(
      params?: SearchSkillsParams,
    ): Promise<SkillListResponse> {
      const query = new URLSearchParams();
      if (params?.q) query.set("q", params.q);
      if (params?.namespace) query.set("namespace", params.namespace);
      return fetchWithAuth(`/api/skills/search?${query}`);
    },

    async installSkill(params: InstallSkillParams): Promise<Skill> {
      return fetchWithAuth("/api/skills/install", {
        method: "POST",
        body: JSON.stringify(params),
      });
    },

    async uninstallSkill(skillId: string): Promise<void> {
      await fetchWithAuth(`/api/skills/${encodeURIComponent(skillId)}`, {
        method: "DELETE",
      });
    },

    async setSkillEnabled(skillId: string, enabled: boolean): Promise<Skill> {
      return fetchWithAuth(
        `/api/skills/${encodeURIComponent(skillId)}/${enabled ? "enable" : "disable"}`,
        { method: "POST" },
      );
    },

    // Conversations
    async getConversations(): Promise<Conversation[]> {
      const deviceIdentity = await ensureIdentity();
      const response = await fetchWithAuth<{ sessions: Conversation[] }>(
        `/api/admin/users/${deviceIdentity.deviceId}/sessions`,
      );
      return response.sessions || [];
    },

    async createConversation(): Promise<Conversation> {
      // Ensure identity exists before creating conversation
      await ensureIdentity();
      const convId = `web-${Date.now()}`;

      // Connect WebSocket to create session implicitly
      connectWebSocket(convId);

      return {
        id: convId,
        title: "New Conversation",
        lastMessage: null,
        updatedAt: Date.now(),
      };
    },

    // The signed-in user's conversations, whichever device they were held on
    async getSavedChats(): Promise<SavedChat[]> {
      const { conversations } = await fetchWithAuth<{
        conversations: SavedChat[];
      }>("/api/conversations");
      return conversations;
    },

    async getSavedMessages(conversationId: string): Promise<SavedMessage[]> {
      const { messages } = await fetchWithAuth<{ messages: SavedMessage[] }>(
        `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
      );
      return messages;
    },

    // The gateway keeps each conversation's text history; deleting a
    // conversation (or clearing all chats) deletes it there too
    async deleteConversation(conversationId: string): Promise<void> {
      await fetchWithAuth(
        `/api/conversations/${encodeURIComponent(conversationId)}`,
        { method: "DELETE" },
      );
    },

    async clearConversations(): Promise<void> {
      await fetchWithAuth("/api/conversations", { method: "DELETE" });
    },

    async getMessages(conversationId: string): Promise<Message[]> {
      const response = await fetchWithAuth<{ messages: Message[] }>(
        `/api/admin/sessions/${conversationId}/messages`,
      );
      return response.messages || [];
    },

    // Chat
    async sendMessage(
      conversationId: string,
      content: string,
      onToken?: (token: string) => void,
      onComplete?: (message: Message) => void,
      onError?: (error: string, code?: string) => void,
      personaId?: string,
      onToolStart?: (toolId: string, name: string) => void,
      onToolResult?: (
        toolId: string,
        name: string,
        invocation: string,
        output: string,
        isError: boolean,
      ) => void,
      attachments?: OutgoingAttachments,
      turnId: string = crypto.randomUUID(),
      { replaces, ...lifecycle }: SendOptions = {},
    ): Promise<void> {
      const refused = await readySocket(conversationId);
      if (refused) {
        onError?.(...refused);
        return;
      }

      // Send the persona and any explicit model pick. No pick (or the legacy
      // "auto") sends no override, so the server runs the default for the
      // user's plan from the gateway's Beacon policy
      const storedModel = localStorage.getItem("beacon-selected-model");
      const modelOverride =
        storedModel && storedModel !== "auto" ? storedModel : undefined;
      const chat: WsIncoming = {
        type: "chat",
        turn_id: turnId,
        live: true,
        replaces,
        content,
        persona_id: personaId,
        model_override: modelOverride,
        // Checked and signed by the app's server before sending
        ...(attachments && {
          images: attachments.images.map((image) => ({
            media_type: image.mediaType,
            data: image.data,
            name: image.name,
          })),
          documents: attachments.documents,
          attachment_receipt: attachments.receipt,
        }),
      };
      messageCallbacks.set(crypto.randomUUID(), {
        conversationId,
        turnId,
        // Sending the message again finds its reply, or starts it when the
        // first try never arrived. Attachments are signed for one send, so
        // those only ask for the reply
        request: attachments ? { type: "resume", turn_id: turnId } : chat,
        askedOn: ws,
        onToken,
        onComplete,
        onError,
        onToolStart,
        onToolResult,
        ...lifecycle,
      });
      sendWsMessage(chat);
    },

    stopReply(turnId: string): void {
      for (const reply of messageCallbacks.values()) {
        if (reply.turnId === turnId) reply.stopped = true;
      }
      sendStop(turnId);
    },

    hasFeature: (feature: GatewayFeature) => features.includes(feature),

    onFeaturesChange(listener: () => void): () => void {
      featureListeners.add(listener);
      return () => featureListeners.delete(listener);
    },

    async resumeReply(
      conversationId: string,
      turnId: string,
      handlers: ReplyHandlers,
    ): Promise<void> {
      const reply: PendingReply = {
        ...handlers,
        conversationId,
        turnId,
        request: { type: "resume", turn_id: turnId },
      };
      const watched = () =>
        [...messageCallbacks.values()].find((r) => r.turnId === turnId);

      // Already on its way to another view of this conversation
      const other = watched();
      if (other) {
        reply.askedOn = other.askedOn;
        messageCallbacks.set(crypto.randomUUID(), reply);
        return;
      }
      const refused = await readySocket(conversationId);
      if (refused) {
        handlers.onError?.(...refused);
        return;
      }
      const alreadyAsked = watched();
      reply.askedOn = alreadyAsked ? alreadyAsked.askedOn : ws;
      messageCallbacks.set(crypto.randomUUID(), reply);
      if (!alreadyAsked) sendWsMessage(reply.request);
    },

    // Persona
    async getPersona(): Promise<PersonaInfo> {
      return fetchWithAuth("/api/persona");
    },

    async getPersonas(): Promise<PersonaListResponse> {
      return fetchWithAuth("/api/personas");
    },

    async switchPersona(personaId: string): Promise<PersonaInfo> {
      return fetchWithAuth(
        `/api/personas/${encodeURIComponent(personaId)}/activate`,
        {
          method: "POST",
        },
      );
    },

    // Marketplace Personas
    async listInstalledPersonas(): Promise<MarketplacePersonaListResponse> {
      return fetchWithAuth("/api/personas/marketplace");
    },

    async searchMarketplacePersonas(
      params?: SearchPersonasParams,
    ): Promise<MarketplacePersonaListResponse> {
      const query = new URLSearchParams();
      if (params?.q) query.set("q", params.q);
      if (params?.namespace) query.set("namespace", params.namespace);
      return fetchWithAuth(`/api/personas/marketplace/search?${query}`);
    },

    async installPersona(
      params: InstallPersonaParams,
    ): Promise<MarketplacePersona> {
      return fetchWithAuth("/api/personas/marketplace/install", {
        method: "POST",
        body: JSON.stringify(params),
      });
    },

    async uninstallPersona(personaId: string): Promise<void> {
      await fetchWithAuth(
        `/api/personas/marketplace/${encodeURIComponent(personaId)}`,
        { method: "DELETE" },
      );
    },

    // System status
    async getStatus(): Promise<SystemStatus> {
      return fetchWithAuth("/api/status");
    },

    // Providers (BYOK)
    async getProviders(): Promise<ProvidersResponse> {
      return fetchWithAuth("/api/providers");
    },

    async configureProvider(
      params: ConfigureProviderParams,
    ): Promise<ConfigureProviderResponse> {
      return fetchWithAuth("/api/providers/configure", {
        method: "POST",
        body: JSON.stringify(params),
      });
    },

    async removeProvider(
      provider: ProviderType,
    ): Promise<{ success: boolean; message: string }> {
      return fetchWithAuth(`/api/providers/${encodeURIComponent(provider)}`, {
        method: "DELETE",
      });
    },

    // Voice API (via gateway)
    voice: {
      async getState(): Promise<VoiceState> {
        return fetchWithAuth("/api/voice/state");
      },

      async toggle(): Promise<boolean> {
        const response = await fetchWithAuth<{ enabled: boolean }>(
          "/api/voice/toggle",
          { method: "POST" },
        );
        return response.enabled;
      },

      async startListening(): Promise<void> {
        await fetchWithAuth("/api/voice/listen/start", { method: "POST" });
      },

      async stopListening(
        conversationId: string | null,
      ): Promise<VoiceTranscriptResult> {
        return fetchWithAuth("/api/voice/listen/stop", {
          method: "POST",
          body: JSON.stringify({ conversation_id: conversationId }),
        });
      },

      async speak(text: string): Promise<void> {
        await fetchWithAuth("/api/voice/speak", {
          method: "POST",
          body: JSON.stringify({ text }),
        });
      },
    } satisfies VoiceApi,

    // Connection management
    connect(sid: string): void {
      connectWebSocket(sid);
    },

    disconnect(): void {
      disconnectWebSocket();
    },

    onPushedMessage(listener: PushedMessageListener): () => void {
      pushedListeners.add(listener);
      return () => {
        pushedListeners.delete(listener);
      };
    },

    // === Gateway-specific extensions ===

    getIdentity(): Promise<DeviceIdentity> {
      return ensureIdentity();
    },

    getConnectionState(): ConnectionState {
      return discovery.getState();
    },

    subscribeToConnectionState(
      callback: (state: ConnectionState) => void,
    ): () => void {
      return discovery.subscribe(callback);
    },

    async connectToGateway(url: string): Promise<void> {
      await discovery.connectTo(url);
    },

    disconnectFromGateway(): void {
      discovery.disconnect();
      disconnectWebSocket();
      stopNodeRegistration();
    },

    getDiscoveredGateways(): DiscoveredGateway[] {
      return discovery.getGateways();
    },

    async startDiscovery(): Promise<void> {
      await discovery.startDiscovery();
    },

    async stopDiscovery(): Promise<void> {
      await discovery.stopDiscovery();
    },

    setAccessToken(token: string | null): void {
      const previous = accessToken;
      const changed = token !== previous;
      accessToken = token;

      // The gateway checks the token only when a connection opens, so a renewed
      // token for the same user is sent on the next connect. Closing an
      // authenticated connection here would cut off a reply mid-stream each
      // time the short-lived token renews
      const previousSubject = previous ? readJwtClaims(previous)?.sub : null;
      const renewal =
        wsAuthenticated &&
        !!token &&
        !!previousSubject &&
        readJwtClaims(token)?.sub === previousSubject;

      // Reconnect WS with fresh token so the gateway sees the new JWT
      if (
        changed &&
        token &&
        !renewal &&
        sessionId &&
        ws?.readyState === WebSocket.OPEN
      ) {
        const currentSessionId = sessionId;
        closeSocket();
        if (messageCallbacks.size) void resumeReplies();
        else connectWebSocket(currentSessionId);
      }
    },

    setTokenRefresher(refresher: (() => Promise<string | null>) | null): void {
      tokenRefresher = refresher;
    },

    async transcribe(audio: Blob): Promise<string> {
      const key = gatewayKey();
      const send = (token: string | null) =>
        fetch(`${getBaseUrl()}/api/voice/transcribe`, {
          method: "POST",
          headers: {
            "Content-Type": audio.type || "audio/webm",
            ...(token && { Authorization: `Bearer ${token}` }),
          },
          body: audio,
        });

      let response = await send(key ?? accessToken);

      if (response.status === 401 && key) {
        await forgetRefusedKey(key);
        throw new GatewayKeyRequiredError();
      }

      if (response.status === 401 && tokenRefresher) {
        response = await send(await refreshAccessToken());
      }

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new TranscriptionError(body?.error?.code ?? null);
      }

      const { text } = (await response.json()) as { text: string };
      return text;
    },
  };

  return client;
}

// Extension interface for gateway-specific features
/** A failed transcription, with the gateway's error code when it sent one */
export class TranscriptionError extends Error {
  constructor(readonly code: string | null) {
    super(code ?? "transcription_failed");
    this.name = "TranscriptionError";
  }
}

export interface GatewayClientExtensions {
  getIdentity(): Promise<DeviceIdentity>;
  getConnectionState(): ConnectionState;
  subscribeToConnectionState(
    callback: (state: ConnectionState) => void,
  ): () => void;
  connectToGateway(url: string): Promise<void>;
  disconnectFromGateway(): void;
  getDiscoveredGateways(): DiscoveredGateway[];
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  /** Set JWT access token for authenticated API calls (BYOK, etc) */
  setAccessToken(token: string | null): void;
  /** Register a callback that returns a fresh token on demand */
  setTokenRefresher(refresher: (() => Promise<string | null>) | null): void;
  /**
   * Transcribe recorded speech to text with the signed-in user's plan
   * @throws {TranscriptionError} when the gateway refuses or fails
   */
  transcribe(audio: Blob): Promise<string>;
}

// Singleton instance
let clientInstance: (ApiClient & GatewayClientExtensions) | null = null;

export function getGatewayClient(): ApiClient & GatewayClientExtensions {
  if (!clientInstance) {
    clientInstance = createGatewayClient();
  }
  return clientInstance;
}
