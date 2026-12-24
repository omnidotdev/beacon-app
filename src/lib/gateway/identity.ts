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

/**
 * Load identity from storage, or create a new one if it doesn't exist
 */
export async function loadOrCreateIdentity(
  defaultName: string,
): Promise<DeviceIdentity> {
  // Load from secure storage (native) or localStorage (web)
  const stored = await loadStoredIdentity();
  if (stored) {
    return stored;
  }

  // Generate new identity
  const identity = await generateIdentity(defaultName);
  await saveIdentity(identity);

  console.log(`[identity] Created new device identity: ${identity.deviceId}`);
  return identity;
}

// === Storage helpers ===

// On the native apps the identity, private key included, lives in the OS
// keychain. An identity left in localStorage (where native apps kept it
// before) moves into the keychain on first load, so the device keeps its ID.
// If the platform has no usable keychain, the native app keeps using
// localStorage rather than making a new identity on every launch. The web app
// always uses localStorage

async function loadStoredIdentity(): Promise<DeviceIdentity | null> {
  try {
    if (hasSecureStorage()) {
      const fromKeychain = await secureGet(IDENTITY_KEY).catch((error) => {
        console.warn("[identity] Secure storage unavailable:", error);
        return undefined;
      });
      if (fromKeychain) return JSON.parse(fromKeychain);

      const legacy = localStorage.getItem(IDENTITY_KEY);
      if (!legacy) return null;
      // Keychain unavailable: keep the identity where it is
      if (fromKeychain === undefined) return JSON.parse(legacy);

      const identity: DeviceIdentity = JSON.parse(legacy);
      try {
        await secureSet(IDENTITY_KEY, legacy);
        localStorage.removeItem(IDENTITY_KEY);
        console.log("[identity] Moved the device identity to secure storage");
      } catch (error) {
        console.warn("[identity] Could not move the identity:", error);
      }
      return identity;
    }

    const stored = localStorage.getItem(IDENTITY_KEY);
    if (stored) return JSON.parse(stored);
  } catch (error) {
    console.warn("[identity] Failed to load stored identity:", error);
  }

  return null;
}

async function saveIdentity(identity: DeviceIdentity): Promise<void> {
  try {
    const serialized = JSON.stringify(identity);

    if (hasSecureStorage()) {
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
