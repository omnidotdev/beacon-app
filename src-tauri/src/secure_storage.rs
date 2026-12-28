//! Secrets kept in the OS keychain: Keychain on macOS and iOS, Credential
//! Manager on Windows, Secret Service on Linux and the BSDs
//!
//! The keychain library has no Android backend, so there the app's own
//! `SecureStore` (Kotlin) keeps them, encrypted with an Android Keystore key.
//! On any other platform every call reports secure storage as unavailable,
//! rather than pretending to keep a value. Errors name what failed, never the
//! value

#[cfg(any(
    target_os = "macos",
    target_os = "ios",
    windows,
    target_os = "linux",
    target_os = "freebsd",
    target_os = "openbsd"
))]
mod keychain {
    use tauri::AppHandle;

    /// The keychain service that holds this app's secrets (its bundle identifier)
    const SERVICE: &str = "dev.omni.beacon";

    fn entry(key: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, key).map_err(|error| unavailable(&error))
    }

    fn unavailable(error: &keyring::Error) -> String {
        format!("secure storage unavailable: {error}")
    }

    /// The value stored under `key`, `None` when there is none
    pub fn get(_app: &AppHandle, key: &str) -> Result<Option<String>, String> {
        match entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(unavailable(&error)),
        }
    }

    /// Store `value` under `key`, replacing any value there
    pub fn set(_app: &AppHandle, key: &str, value: &str) -> Result<(), String> {
        entry(key)?
            .set_password(value)
            .map_err(|error| unavailable(&error))
    }

    /// Remove the value under `key`; removing one that is absent succeeds
    pub fn delete(_app: &AppHandle, key: &str) -> Result<(), String> {
        match entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(unavailable(&error)),
        }
    }
}

#[cfg(target_os = "android")]
mod keychain {
    use std::sync::mpsc;
    use std::time::Duration;

    use jni::objects::{JObject, JString, JValue};
    use jni::JNIEnv;
    use tauri::{AppHandle, Manager};

    /// Longest wait for the app's main thread to run a call
    const CALL_TIMEOUT: Duration = Duration::from_secs(10);

    const GET: &str = "(Ljava/lang/String;)Ljava/lang/String;";
    const SET: &str = "(Ljava/lang/String;Ljava/lang/String;)V";
    const DELETE: &str = "(Ljava/lang/String;)V";

    /// Run `call` with the app's `MainActivity` on its main thread, and wait
    /// for the result. Must not be called from the main thread
    fn with_activity<T: Send + 'static>(
        app: &AppHandle,
        call: impl FnOnce(&mut JNIEnv, &JObject) -> jni::errors::Result<T> + Send + 'static,
    ) -> Result<T, String> {
        let window = app
            .get_webview_window("main")
            .ok_or("secure storage unavailable: no main window")?;
        let (sender, receiver) = mpsc::channel();

        window
            .with_webview(move |webview| {
                webview.jni_handle().exec(move |env, activity, _webview| {
                    let result = call(env, activity).map_err(|error| {
                        // A thrown Java exception stays pending until cleared,
                        // and any later JNI call would abort the app
                        if env.exception_check().unwrap_or(false) {
                            let _ = env.exception_describe();
                            let _ = env.exception_clear();
                        }
                        format!("secure storage unavailable: {error}")
                    });
                    let _ = sender.send(result);
                });
            })
            .map_err(|error| format!("secure storage unavailable: {error}"))?;

        receiver
            .recv_timeout(CALL_TIMEOUT)
            .map_err(|_| "secure storage did not answer".to_string())?
    }

    /// The value stored under `key`, `None` when there is none
    pub fn get(app: &AppHandle, key: &str) -> Result<Option<String>, String> {
        let key = key.to_string();
        with_activity(app, move |env, activity| {
            let key = env.new_string(key)?;
            let value = env
                .call_method(activity, "secureGet", GET, &[JValue::Object(&key)])?
                .l()?;
            if value.is_null() {
                return Ok(None);
            }
            let value = JString::from(value);
            let value = env.get_string(&value)?;
            Ok(Some(value.into()))
        })
    }

    /// Store `value` under `key`, replacing any value there
    pub fn set(app: &AppHandle, key: &str, value: &str) -> Result<(), String> {
        let (key, value) = (key.to_string(), value.to_string());
        with_activity(app, move |env, activity| {
            let key = env.new_string(key)?;
            let value = env.new_string(value)?;
            let args = [JValue::Object(&key), JValue::Object(&value)];
            env.call_method(activity, "secureSet", SET, &args)?.v()
        })
    }

    /// Remove the value under `key`; removing one that is absent succeeds
    pub fn delete(app: &AppHandle, key: &str) -> Result<(), String> {
        let key = key.to_string();
        with_activity(app, move |env, activity| {
            let key = env.new_string(key)?;
            env.call_method(activity, "secureDelete", DELETE, &[JValue::Object(&key)])?
                .v()
        })
    }
}

#[cfg(not(any(
    target_os = "macos",
    target_os = "ios",
    windows,
    target_os = "linux",
    target_os = "freebsd",
    target_os = "openbsd",
    target_os = "android"
)))]
mod keychain {
    use tauri::AppHandle;

    const UNAVAILABLE: &str = "secure storage unavailable on this platform";

    pub fn get(_app: &AppHandle, _key: &str) -> Result<Option<String>, String> {
        Err(UNAVAILABLE.to_string())
    }

    pub fn set(_app: &AppHandle, _key: &str, _value: &str) -> Result<(), String> {
        Err(UNAVAILABLE.to_string())
    }

    pub fn delete(_app: &AppHandle, _key: &str) -> Result<(), String> {
        Err(UNAVAILABLE.to_string())
    }
}

pub use keychain::{delete, get, set};
