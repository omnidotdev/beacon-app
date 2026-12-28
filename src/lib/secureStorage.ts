// Secrets kept in the OS keychain on the native apps (Keychain on macOS and
// iOS, Credential Manager on Windows, Secret Service on Linux, the Keystore on
// Android), through the app's secure storage commands. Each call throws when the platform has no
// usable keychain, so a caller can decide how to fall back. Errors never
// carry the value

import { isNative } from "./platform";

/** Whether this platform keeps secrets in an OS keychain */
export function hasSecureStorage(): boolean {
  return isNative();
}

async function invokeStorage<T>(
  command: string,
  args: Record<string, string>,
): Promise<T> {
  if (!hasSecureStorage()) {
    throw new Error("Secure storage is only available in the native app");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(command, args);
}

/** The value stored under `key`, or null when there is none */
export async function secureGet(key: string): Promise<string | null> {
  return (
    (await invokeStorage<string | null>("get_secure_storage", { key })) ?? null
  );
}

/** Store `value` under `key`, replacing any value there */
export async function secureSet(key: string, value: string): Promise<void> {
  await invokeStorage<void>("set_secure_storage", { key, value });
}

/** Remove the value under `key`; removing one that is absent succeeds */
export async function secureDelete(key: string): Promise<void> {
  await invokeStorage<void>("delete_secure_storage", { key });
}
