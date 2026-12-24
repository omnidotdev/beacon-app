//! Secrets kept in the OS keychain: Keychain on macOS and iOS, Credential
//! Manager on Windows, Secret Service on Linux and the BSDs
//!
//! The keychain library has no backend for other platforms (Android has no
//! Keystore support), so there every call reports secure storage as
//! unavailable, rather than pretending to keep a value. Errors name what
//! failed, never the value

#[cfg(any(
    target_os = "macos",
    target_os = "ios",
    windows,
    target_os = "linux",
    target_os = "freebsd",
    target_os = "openbsd"
))]
mod keychain {
    /// The keychain service that holds this app's secrets (its bundle identifier)
    const SERVICE: &str = "dev.omni.beacon";

    fn entry(key: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, key).map_err(|error| unavailable(&error))
    }

    fn unavailable(error: &keyring::Error) -> String {
        format!("secure storage unavailable: {error}")
    }

    /// The value stored under `key`, `None` when there is none
    pub fn get(key: &str) -> Result<Option<String>, String> {
        match entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(unavailable(&error)),
        }
    }

    /// Store `value` under `key`, replacing any value there
    pub fn set(key: &str, value: &str) -> Result<(), String> {
        entry(key)?
            .set_password(value)
            .map_err(|error| unavailable(&error))
    }

    /// Remove the value under `key`; removing one that is absent succeeds
    pub fn delete(key: &str) -> Result<(), String> {
        match entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(unavailable(&error)),
        }
    }
}

#[cfg(not(any(
    target_os = "macos",
    target_os = "ios",
    windows,
    target_os = "linux",
    target_os = "freebsd",
    target_os = "openbsd"
)))]
mod keychain {
    const UNAVAILABLE: &str = "secure storage unavailable on this platform";

    pub fn get(_key: &str) -> Result<Option<String>, String> {
        Err(UNAVAILABLE.to_string())
    }

    pub fn set(_key: &str, _value: &str) -> Result<(), String> {
        Err(UNAVAILABLE.to_string())
    }

    pub fn delete(_key: &str) -> Result<(), String> {
        Err(UNAVAILABLE.to_string())
    }
}

pub use keychain::{delete, get, set};
