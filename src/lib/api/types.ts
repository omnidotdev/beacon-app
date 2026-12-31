// Shared API types for both HTTP and IPC clients

// Skills

export type SkillSource =
  | { type: "local" }
  | { type: "manifold"; namespace: string; repository: string }
  | { type: "bundled" };

export interface Skill {
  id: string;
  name: string;
  description: string;
  version: string | null;
  author: string | null;
  tags: string[];
  permissions: string[];
  source: SkillSource;
  enabled: boolean;
  installed_at: string | null;
}

export interface SkillListResponse {
  skills: Skill[];
  total: number;
}

export interface SearchSkillsParams {
  q?: string;
  namespace?: string;
}

export interface InstallSkillParams {
  namespace: string;
  skill_id: string;
}

// Conversations

export interface Conversation {
  id: string;
  title: string;
  lastMessage: string | null;
  updatedAt: number;
}

/** A conversation the gateway keeps for the signed-in user */
export interface SavedChat {
  id: string;
  /** The start of its first message, or null when it holds no message */
  firstMessage: string | null;
  updatedAt: number;
}

/** A message the gateway keeps, under its own id */
export interface SavedMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: number;
  isError?: boolean;
  /** What was sent with the message, kept with its conversation */
  attachments?: MessageAttachment[];
  /** The gateway's id for a reply, which asking for a new one names */
  gatewayId?: string;
}

/** An image or file sent with a message, as shown in the conversation */
export interface MessageAttachment {
  id: string;
  kind: "image" | "file";
  name: string;
  /** An image's `data:` URL */
  src?: string;
  /** A file's kind: PDF, text, Markdown, or CSV */
  detail?: string;
}

/**
 * A message's attachments as sent to the gateway, after the app's server
 * checked them: screened images (with the receipt that signs them) and the
 * text read from each file
 */
export interface OutgoingAttachments {
  images: { mediaType: string; data: string; name?: string }[];
  documents: { name: string; kind: string; text: string; truncated: boolean }[];
  receipt?: string;
}

// Persona

export interface PersonaInfo {
  id: string;
  name: string;
  tagline: string | null;
  avatar: string | null;
  accent_color?: string;
}

export interface PersonaListResponse {
  personas: PersonaInfo[];
  active_id: string;
}

// Marketplace Personas

export type PersonaSource =
  | { type: "local" }
  | { type: "manifold"; namespace: string };

export interface MarketplacePersona {
  id: string;
  name: string;
  tagline: string | null;
  avatar: string | null;
  accent_color: string | null;
  icon: string | null;
  source: PersonaSource;
  installed_at: string | null;
}

export interface MarketplacePersonaListResponse {
  personas: MarketplacePersona[];
  total: number;
}

export interface SearchPersonasParams {
  q?: string;
  namespace?: string;
}

export interface InstallPersonaParams {
  namespace: string;
  persona_id: string;
}

// System status

export interface SystemStatus {
  version: string;
  persona_id: string;
  model?: {
    id: string;
    provider: string;
  };
  voice_available: boolean;
}

// Providers (BYOK)

export type ProviderType =
  | "openai"
  | "anthropic"
  | "openrouter"
  | "omni_credits";

export type ProviderStatus =
  | "configured"
  | "not_configured"
  | "coming_soon"
  | "invalid";

export interface ProviderInfo {
  id: ProviderType;
  name: string;
  description: string;
  status: ProviderStatus;
  active: boolean;
  api_key_url: string | null;
  coming_soon: boolean;
  features: string[];
  keyHint?: string | null;
}

export interface ProvidersResponse {
  providers: ProviderInfo[];
  active_provider: ProviderType | null;
}

// Managed models (served by the Synapse gateway's Beacon policy)

export interface ManagedModel {
  /** Provider-prefixed gateway id, sent as the model override */
  id: string;
  name: string;
  /** Whether turns run on this model when nothing is picked */
  default: boolean;
  context_window: number | null;
  /** Retail AI credits per million tokens; null when not billed */
  credits_per_mtok: { input: number; output: number } | null;
}

export interface ManagedModelsResponse {
  models: ManagedModel[];
  default_model: string | null;
}

export interface ConfigureProviderParams {
  provider: ProviderType;
  api_key?: string;
  model?: string;
}

export interface ConfigureProviderResponse {
  success: boolean;
  message: string;
  provider: ProviderInfo;
}

// Voice

export interface VoiceState {
  enabled: boolean;
  listening: boolean;
}

export interface VoiceTranscriptResult {
  conversationId: string;
  transcript: string;
  createdConversation: boolean;
}

// Chat events (for streaming)

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
  isStreaming?: boolean;
  isError?: boolean;
  attachments?: MessageAttachment[];
  gatewayId?: string;
}

// API client interface

export interface VoiceApi {
  getState(): Promise<VoiceState>;
  toggle(): Promise<boolean>;
  startListening(): Promise<void>;
  stopListening(conversationId: string | null): Promise<VoiceTranscriptResult>;
  speak(text: string): Promise<void>;
}

/** What a view waiting for a reply hears about it */
export interface ReplyHandlers {
  onToken?: (token: string) => void;
  onComplete?: (message: Message) => void;
  /** `code` is the gateway error code (e.g. `out_of_credits`), when sent */
  onError?: (error: string, code?: string) => void;
  onToolStart?: (toolId: string, name: string) => void;
  onToolResult?: (
    toolId: string,
    name: string,
    invocation: string,
    output: string,
    isError: boolean,
  ) => void;
  /** The connection came back and the reply is sent again from its start */
  onRestart?: () => void;
  /** The gateway threw away the text so far and writes the reply again */
  onTextRestart?: () => void;
  /** Nobody watches the reply anymore; it finishes on the gateway */
  onDetach?: () => void;
}

/** How a message is sent, beyond its content */
export interface SendOptions
  extends Pick<ReplyHandlers, "onDetach" | "onRestart" | "onTextRestart"> {
  /** The gateway's id for the reply this one replaces */
  replaces?: string;
}

/**
 * What a gateway can do beyond answering: stop a reply, and answer the last
 * message again. An older one names none
 */
export type GatewayFeature = "stop" | "replace";

export interface ApiClient {
  // Skills
  listInstalledSkills(): Promise<SkillListResponse>;
  getSkill(skillId: string): Promise<Skill>;
  searchSkills(params?: SearchSkillsParams): Promise<SkillListResponse>;
  installSkill(params: InstallSkillParams): Promise<Skill>;
  uninstallSkill(skillId: string): Promise<void>;
  setSkillEnabled(skillId: string, enabled: boolean): Promise<Skill>;

  // Conversations (native) / Sessions (web)
  getConversations(): Promise<Conversation[]>;
  createConversation(): Promise<Conversation>;
  /** The signed-in user's conversations kept by the gateway, newest first */
  getSavedChats?(): Promise<SavedChat[]>;
  /** What the gateway keeps of one, oldest first; empty when it keeps none */
  getSavedMessages?(conversationId: string): Promise<SavedMessage[]>;
  /** Delete a conversation's history on the gateway */
  deleteConversation(conversationId: string): Promise<void>;
  /** Delete the history of every conversation on the gateway (Clear all chats) */
  clearConversations?(): Promise<void>;
  getMessages(conversationId: string): Promise<Message[]>;

  // Chat
  sendMessage(
    conversationId: string,
    content: string,
    onToken?: (token: string) => void,
    onComplete?: (message: Message) => void,
    /** `code` is the gateway error code (e.g. `out_of_credits`), when sent */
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
    /** Names the reply, to pick it up with `resumeReply` */
    turnId?: string,
    options?: SendOptions,
  ): Promise<void>;
  /** Stop a reply being written. It completes with what it said so far */
  stopReply?(turnId: string): void;
  /** What the connected gateway can do */
  hasFeature?(feature: GatewayFeature): boolean;
  /** Hear when what the gateway can do changes; returns how to stop */
  onFeaturesChange?(listener: () => void): () => void;
  /**
   * Pick up the reply to an earlier message: everything it said so far, then
   * the rest as it comes
   */
  resumeReply?(
    conversationId: string,
    turnId: string,
    handlers: ReplyHandlers,
  ): Promise<void>;

  // Persona
  getPersona(): Promise<PersonaInfo>;
  getPersonas(): Promise<PersonaListResponse>;
  switchPersona(personaId: string): Promise<PersonaInfo>;

  // Marketplace Personas
  listInstalledPersonas(): Promise<MarketplacePersonaListResponse>;
  searchMarketplacePersonas(
    params?: SearchPersonasParams,
  ): Promise<MarketplacePersonaListResponse>;
  installPersona(params: InstallPersonaParams): Promise<MarketplacePersona>;
  uninstallPersona(personaId: string): Promise<void>;

  // System status
  getStatus(): Promise<SystemStatus>;

  // Providers (BYOK)
  getProviders(): Promise<ProvidersResponse>;
  configureProvider(
    params: ConfigureProviderParams,
  ): Promise<ConfigureProviderResponse>;
  removeProvider(
    provider: ProviderType,
  ): Promise<{ success: boolean; message: string }>;

  // Voice (null on web)
  voice: VoiceApi | null;

  // Connection management (for WebSocket cleanup)
  connect?(sessionId: string): void;
  disconnect?(): void;
  /**
   * Listen for results the gateway delivers on its own (a scheduled run's),
   * each a message of its own. Returns the unsubscribe
   */
  onPushedMessage?(listener: PushedMessageListener): () => void;
}

/**
 * A result the gateway delivered on its own, with the conversation whose
 * connection it arrived on (`null` when none is connected)
 */
export type PushedMessageListener = (
  content: string,
  conversationId: string | null,
) => void;
