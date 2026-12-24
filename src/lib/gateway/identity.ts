// Device identity management using Ed25519 cryptography
//
// Each app instance has a unique device identity for authenticating
// with the gateway using challenge-response

import * as ed from "@noble/ed25519";

// Use sha512 for ed25519
import { sha512 } from "@noble/hashes/sha2.js";

import { isNative } from "../platform";
import { hasSecureStorage, secureGet, secureSet } from "../secureStorage";

ed.etc.sha512Sync = (...m) => sha512(ed.etc.concatBytes(...m));

// Storage keys
const IDENTITY_KEY = "beacon_device_identity";
const STORAGE_VERSION = 1;

export interface DeviceIdentity {
  // Unique device identifier (truncated SHA-256 of public key)
  deviceId: string;

  // Ed25519 public key (base64 encoded)
  publicKey: string;

  // Ed25519 private key (base64 encoded) - stored securely
  privateKey: string;

  // Human-readable device name
  name: string;

  // Platform identifier (e.g., "web", "macos", "linux")
  platform: string;

  // When the identity was created
  createdAt: string;

  // Storage version for migrations
  version: number;
}

/**
 * Generate a new device identity with a random Ed25519 keypair
 */
async function generateIdentity(name: string): Promise<DeviceIdentity> {
  // Generate random private key
  const privateKey = ed.utils.randomPrivateKey();
  const publicKey = await ed.getPublicKeyAsync(privateKey);

  // Compute device ID as SHA-256 of public key (first 16 bytes = 32 hex chars)
  const deviceId = await computeDeviceId(publicKey);

  // Detect platform
  const platform = detectPlatform();

  return {
    deviceId,
    publicKey: base64Encode(publicKey),
    privateKey: base64Encode(privateKey),
    name,
    platform,
    createdAt: new Date().toISOString(),
    version: STORAGE_VERSION,
  };
}

// The identity for this run: loaded once and shared, so callers starting at
// once (the gateway client and node registration) never create two
// identities, and the keychain is read once per run. A failed load is not
// kept, so the next call tries again
let identityLoad: Promise<DeviceIdentity> | null = null;

/**
 * Load identity from storage, or create a new one if it doesn't exist
 */
export function loadOrCreateIdentity(
  defaultName: string,
): Promise<DeviceIdentity> {
  identityLoad ??= loadOrCreate(defaultName).catch((error: unknown) => {
    identityLoad = null;
    throw error;
  });
  return identityLoad;
}

/**
 * Forget the identity loaded this run, so the next load reads storage again
 * (a fresh launch, in tests)
 * @knipignore
 */
export function forgetLoadedIdentity(): void {
  identityLoad = null;
}

async function loadOrCreate(defaultName: string): Promise<DeviceIdentity> {
  // Load from secure storage (native) or localStorage (web)
  const { identity: stored, keychainReadable } = await loadStoredIdentity();
  if (stored) {
    return stored;
  }

  // Generate new identity
  const identity = await generateIdentity(defaultName);
  await saveIdentity(identity, keychainReadable);

  console.log(`[identity] Created new device identity: ${identity.deviceId}`);
  return identity;
}

// === Storage helpers ===

// On the native apps the identity, private key included, lives in the OS
// keychain. An identity left in localStorage (where native apps kept it
// before) moves into the keychain on first load, so the device keeps its ID;
// when both hold one, the keychain's wins and the localStorage copy goes. If
// the keychain cannot be read, nothing is written to it (a read that failed
// may still hide an identity there), and the native app uses localStorage
// rather than making a new identity on every launch. The web app always uses
// localStorage

interface StoredIdentity {
  identity: DeviceIdentity | null;
  /** Whether the keychain answered, so a new identity may be written to it */
  keychainReadable: boolean;
}

async function loadStoredIdentity(): Promise<StoredIdentity> {
  if (!hasSecureStorage()) {
    return { identity: readLocal(), keychainReadable: false };
  }

  let fromKeychain: string | null;
  try {
    fromKeychain = await secureGet(IDENTITY_KEY);
  } catch (error) {
    console.warn("[identity] Secure storage unavailable:", error);
    return { identity: readLocal(), keychainReadable: false };
  }

  const inKeychain = fromKeychain ? parse(fromKeychain) : null;
  if (inKeychain) {
    // An older copy in localStorage is stale next to the keychain's
    localStorage.removeItem(IDENTITY_KEY);
    return { identity: inKeychain, keychainReadable: true };
  }

  // Nothing usable in the keychain (absent, or an entry that does not parse,
  // which the copy below replaces): keep a localStorage copy

  const legacy = localStorage.getItem(IDENTITY_KEY);
  const identity = legacy ? parse(legacy) : null;
  if (legacy && identity) {
    try {
      await secureSet(IDENTITY_KEY, legacy);
      localStorage.removeItem(IDENTITY_KEY);
      console.log("[identity] Moved the device identity to secure storage");
    } catch (error) {
      console.warn("[identity] Could not move the identity:", error);
    }
  }
  return { identity, keychainReadable: true };
}

function readLocal(): DeviceIdentity | null {
  const stored = localStorage.getItem(IDENTITY_KEY);
  return stored ? parse(stored) : null;
}

/** The identity in `serialized`, or null when it is not a whole identity */
function parse(serialized: string): DeviceIdentity | null {
  try {
    const identity: Partial<DeviceIdentity> | null = JSON.parse(serialized);
    const whole =
      typeof identity?.deviceId === "string" &&
      typeof identity.publicKey === "string" &&
      typeof identity.privateKey === "string";
    if (whole) return identity as DeviceIdentity;
    console.warn("[identity] Stored identity is incomplete, ignoring it");
  } catch (error) {
    console.warn("[identity] Failed to load stored identity:", error);
  }
  return null;
}

/**
 * Save `identity`: in the keychain when it answered the read, otherwise (on
 * the web, or a native app whose keychain failed) in localStorage
 */
async function saveIdentity(
  identity: DeviceIdentity,
  useKeychain: boolean,
): Promise<void> {
  try {
    const serialized = JSON.stringify(identity);

    if (useKeychain) {
      try {
        await secureSet(IDENTITY_KEY, serialized);
        return;
      } catch (error) {
        // No usable keychain: keep the identity, so the device keeps its ID
        console.warn("[identity] Secure storage unavailable:", error);
      }
    }
    localStorage.setItem(IDENTITY_KEY, serialized);
  } catch (error) {
    console.error("[identity] Failed to save identity:", error);
    throw error;
  }
}

// === Crypto helpers ===

async function computeDeviceId(publicKey: Uint8Array): Promise<string> {
  // Create a copy of the buffer to ensure it's a proper ArrayBuffer
  const buffer = new Uint8Array(publicKey).buffer;
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(hash);
  // Take first 16 bytes = 32 hex chars
  return Array.from(bytes.slice(0, 16))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function base64Encode(data: Uint8Array): string {
  // Use standard base64 encoding
  return btoa(String.fromCharCode(...data));
}

function detectPlatform(): string {
  if (typeof window === "undefined") {
    return "server";
  }

  if (isNative()) {
    // Get more specific platform from Tauri
    const userAgent = navigator.userAgent.toLowerCase();
    if (userAgent.includes("mac")) return "macos";
    if (userAgent.includes("linux")) return "linux";
    if (userAgent.includes("win")) return "windows";
    return "desktop";
  }

  // Web browser
  const userAgent = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(userAgent)) return "ios-web";
  if (/android/.test(userAgent)) return "android-web";
  return "web";
}
