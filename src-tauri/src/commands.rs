//! Tauri IPC commands
//!
//! These commands are minimal - most functionality is provided by the
//! beacon-gateway over HTTP/WebSocket. The app mainly handles:
//! - Gateway connection management
//! - Secure storage for device identity
//! - Native OS integrations

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::{gateway, mdns, secure_storage, AppState, GatewayState};

// === Gateway Management ===

/// Gateway status response
#[derive(Debug, Serialize)]
pub struct GatewayStatus {
    pub state: String,
    pub url: Option<String>,
    pub is_sidecar: bool,
    pub error: Option<String>,
}

/// Get current gateway connection status
#[tauri::command]
pub async fn get_gateway_status(state: State<'_, Arc<AppState>>) -> Result<GatewayStatus, String> {
    let gateway_state = state.gateway_state.read().await;

    Ok(match &*gateway_state {
        GatewayState::Disconnected => GatewayStatus {
            state: "disconnected".to_string(),
            url: None,
            is_sidecar: false,
            error: None,
        },
        GatewayState::Starting => GatewayStatus {
            state: "starting".to_string(),
            url: None,
            is_sidecar: true,
            error: None,
        },
        GatewayState::Connected { url, is_sidecar } => GatewayStatus {
            state: "connected".to_string(),
            url: Some(url.clone()),
            is_sidecar: *is_sidecar,
            error: None,
        },
        GatewayState::Failed { error } => GatewayStatus {
            state: "failed".to_string(),
            url: None,
            is_sidecar: false,
            error: Some(error.clone()),
        },
    })
}

/// Start gateway request
#[derive(Debug, Deserialize)]
pub struct StartGatewayRequest {
    /// Optional URL to connect to (if not provided, starts sidecar)
    pub url: Option<String>,
}

/// Start or connect to gateway
#[tauri::command]
pub async fn start_gateway(
    state: State<'_, Arc<AppState>>,
    request: Option<StartGatewayRequest>,
) -> Result<GatewayStatus, String> {
    let request = request.unwrap_or(StartGatewayRequest { url: None });

    if let Some(url) = request.url {
        // Connect to external gateway
        tracing::info!(url = %url, "connecting to external gateway");

        if gateway::probe_gateway(&url).await {
            *state.gateway_state.write().await = GatewayState::Connected {
                url: url.clone(),
                is_sidecar: false,
            };
            *state.gateway_url.write().await = Some(url.clone());

            Ok(GatewayStatus {
                state: "connected".to_string(),
                url: Some(url),
                is_sidecar: false,
                error: None,
            })
        } else {
            Err(format!("failed to connect to gateway at {url}"))
        }
    } else {
        // Start sidecar
        gateway::start_sidecar(&state).await?;
        get_gateway_status(state).await
    }
}

/// Stop gateway (only affects sidecar)
#[tauri::command]
pub async fn stop_gateway(state: State<'_, Arc<AppState>>) -> Result<(), String> {
    gateway::stop_sidecar(&state).await;
    Ok(())
}

// === Local Network Discovery ===

/// Start looking for gateways on the local network; each one found is sent
/// to the webview as an `mdns-gateway-found` event. Starting again while a
/// search runs does nothing
///
/// # Errors
///
/// Fails when the device cannot search the local network
#[tauri::command]
pub async fn start_mdns_discovery(
    app: AppHandle,
    state: State<'_, mdns::MdnsState>,
) -> Result<(), mdns::MdnsError> {
    mdns::start(&app, &state)
}

/// Stop looking for gateways on the local network
#[tauri::command]
pub async fn stop_mdns_discovery(
    app: AppHandle,
    state: State<'_, mdns::MdnsState>,
) -> Result<(), mdns::MdnsError> {
    mdns::stop(&app, &state);
    Ok(())
}

// === Secure Storage ===

/// Get a value from the OS keychain, `None` when nothing is stored
///
/// # Errors
///
/// Fails when the platform has no usable keychain, so the app can fall back
#[tauri::command]
pub async fn get_secure_storage(app: AppHandle, key: String) -> Result<Option<String>, String> {
    off_runtime(move || secure_storage::get(&app, &key)).await
}

/// Store a value in the OS keychain, replacing any value already there
///
/// # Errors
///
/// Fails when the platform has no usable keychain, so the app can fall back
#[tauri::command]
pub async fn set_secure_storage(app: AppHandle, key: String, value: String) -> Result<(), String> {
    off_runtime(move || secure_storage::set(&app, &key, &value)).await
}

/// Remove a value from the OS keychain; removing one that is absent succeeds
///
/// # Errors
///
/// Fails when the platform has no usable keychain
#[tauri::command]
pub async fn delete_secure_storage(app: AppHandle, key: String) -> Result<(), String> {
    off_runtime(move || secure_storage::delete(&app, &key)).await
}

/// Run a blocking keychain call on the blocking pool, since it can wait on a
/// system prompt or D-Bus and would otherwise stall the async runtime
async fn off_runtime<T: Send + 'static>(
    call: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(call)
        .await
        .map_err(|e| format!("secure storage task failed: {e}"))?
}
