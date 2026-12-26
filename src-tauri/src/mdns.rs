//! Local network gateway discovery over mDNS
//!
//! Browses for `_beacon-gateway._tcp.local.`, the service the beacon gateway
//! advertises (`beacon/src/discovery/mdns.rs`), and emits
//! `mdns-gateway-found` to the webview for every resolved gateway. The page
//! side lives in `src/lib/gateway/discovery.ts`
//!
//! On Android, Wi-Fi drops multicast packets unless the app holds a
//! `WifiManager.MulticastLock`, so the browse asks `MainActivity` to hold one
//! while it runs (see `scripts/patchAndroidMainActivity.ts`)

use std::collections::{HashMap, HashSet};
use std::net::IpAddr;
use std::sync::{Mutex, PoisonError};

use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};

/// Service type the gateway advertises
pub const SERVICE_TYPE: &str = "_beacon-gateway._tcp.local.";

/// Event emitted to the webview for each resolved gateway
pub const GATEWAY_FOUND_EVENT: &str = "mdns-gateway-found";

/// Version shown when a gateway does not advertise one
const UNKNOWN_VERSION: &str = "unknown";

/// Discovery errors returned to the webview
#[derive(Debug, thiserror::Error)]
pub enum MdnsError {
    /// The mDNS daemon could not start, e.g. no usable network interface
    #[error("could not start local network discovery: {0}")]
    Daemon(#[source] mdns_sd::Error),

    /// The daemon started but refused the browse request
    #[error("could not search the local network for gateways: {0}")]
    Browse(#[source] mdns_sd::Error),
}

impl Serialize for MdnsError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// A gateway found on the local network, in the shape the webview expects
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GatewayFound {
    pub device_id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub version: String,
    pub persona: String,
    pub voice: bool,
    pub tls: bool,
}

/// Managed state holding the running browse, if any
#[derive(Default)]
pub struct MdnsState {
    daemon: Mutex<Option<ServiceDaemon>>,
}

/// Start browsing for gateways; a no-op when a browse is already running
///
/// # Errors
///
/// Fails when the mDNS daemon cannot start or refuses the browse
pub fn start<R: Runtime>(app: &AppHandle<R>, state: &MdnsState) -> Result<(), MdnsError> {
    let mut slot = state.daemon.lock().unwrap_or_else(PoisonError::into_inner);
    if slot.is_some() {
        return Ok(());
    }

    // Hold the multicast lock before the first query goes out, so the replies
    // to it are not dropped
    set_multicast_wanted(app, true);

    let daemon = match ServiceDaemon::new() {
        Ok(daemon) => daemon,
        Err(e) => {
            set_multicast_wanted(app, false);
            return Err(MdnsError::Daemon(e));
        }
    };

    let receiver = match daemon.browse(SERVICE_TYPE) {
        Ok(receiver) => receiver,
        Err(e) => {
            shutdown(&daemon);
            set_multicast_wanted(app, false);
            return Err(MdnsError::Browse(e));
        }
    };

    // The receiver closes when the browse stops or the daemon shuts down,
    // which ends this thread
    let app = app.clone();
    std::thread::spawn(move || {
        while let Ok(event) = receiver.recv() {
            match event {
                ServiceEvent::ServiceResolved(info) => {
                    let Some(gateway) = gateway_from_info(&info) else {
                        tracing::debug!(
                            service = info.get_fullname(),
                            "skipping gateway with no device id or address"
                        );
                        continue;
                    };
                    tracing::info!(
                        name = %gateway.name,
                        host = %gateway.host,
                        port = gateway.port,
                        "gateway found on the local network"
                    );
                    if let Err(e) = app.emit(GATEWAY_FOUND_EVENT, &gateway) {
                        tracing::warn!(error = %e, "failed to emit discovered gateway");
                    }
                }
                ServiceEvent::SearchStopped(_) => break,
                _ => {}
            }
        }
    });

    tracing::info!(service_type = SERVICE_TYPE, "mDNS discovery started");
    *slot = Some(daemon);
    Ok(())
}

/// Stop browsing and shut the daemon down; a no-op when nothing is running
pub fn stop<R: Runtime>(app: &AppHandle<R>, state: &MdnsState) {
    let daemon = state
        .daemon
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take();

    if let Some(daemon) = daemon {
        if let Err(e) = daemon.stop_browse(SERVICE_TYPE) {
            tracing::debug!(error = %e, "mDNS stop_browse failed");
        }
        shutdown(&daemon);
        set_multicast_wanted(app, false);
        tracing::info!("mDNS discovery stopped");
    }
}

/// Shut a daemon down, logging rather than failing, since nothing can be done
fn shutdown(daemon: &ServiceDaemon) {
    if let Err(e) = daemon.shutdown() {
        tracing::debug!(error = %e, "mDNS daemon shutdown failed");
    }
}

/// Build the webview payload from a resolved service
fn gateway_from_info(info: &ServiceInfo) -> Option<GatewayFound> {
    let txt: HashMap<String, String> = info
        .get_properties()
        .iter()
        .map(|p| (p.key().to_string(), p.val_str().to_string()))
        .collect();

    parse_gateway(
        info.get_fullname(),
        info.get_hostname(),
        info.get_port(),
        info.get_addresses(),
        &txt,
    )
}

/// Map a resolved service's records to the webview payload
///
/// Returns `None` when the service carries no `device_id` (the webview keys
/// gateways by it) or no address the app can reach
pub fn parse_gateway(
    fullname: &str,
    hostname: &str,
    port: u16,
    addresses: &HashSet<IpAddr>,
    txt: &HashMap<String, String>,
) -> Option<GatewayFound> {
    let device_id = txt
        .get("device_id")
        .map(|v| v.trim())
        .filter(|v| !v.is_empty())?;
    let host = pick_host(addresses, hostname)?;

    // The instance name is the fullname without the service type suffix
    let name = fullname
        .strip_suffix(SERVICE_TYPE)
        .and_then(|n| n.strip_suffix('.'))
        .filter(|n| !n.is_empty())
        .unwrap_or(fullname);

    let text = |key: &str| txt.get(key).map(|v| v.trim()).unwrap_or_default();
    let version = match text("version") {
        "" => UNKNOWN_VERSION,
        v => v,
    };

    Some(GatewayFound {
        device_id: device_id.to_string(),
        name: name.to_string(),
        host,
        port,
        version: version.to_string(),
        persona: text("persona").to_string(),
        voice: is_true(text("voice")),
        tls: is_true(text("tls")),
    })
}

/// Read a TXT boolean the way the gateway writes it (`"true"`/`"false"`)
fn is_true(value: &str) -> bool {
    value.eq_ignore_ascii_case("true") || value == "1"
}

/// Pick the address the webview should build the gateway URL from
///
/// Prefers a routable IPv4 address, then a link-local IPv4 one, then a
/// non-link-local IPv6 one in brackets (link-local IPv6 needs a zone id, which
/// a URL cannot carry), and falls back to the advertised `.local` hostname
fn pick_host(addresses: &HashSet<IpAddr>, hostname: &str) -> Option<String> {
    let rank = |ip: &IpAddr| -> Option<u8> {
        match ip {
            IpAddr::V4(v4) if v4.is_loopback() || v4.is_unspecified() => None,
            IpAddr::V4(v4) if v4.is_link_local() => Some(1),
            IpAddr::V4(_) => Some(0),
            IpAddr::V6(v6) if v6.is_loopback() || v6.is_unspecified() => None,
            // fe80::/10
            IpAddr::V6(v6) if (v6.segments()[0] & 0xffc0) == 0xfe80 => None,
            IpAddr::V6(_) => Some(2),
        }
    };

    let best = addresses
        .iter()
        .filter_map(|ip| rank(ip).map(|r| (r, *ip)))
        .min();

    match best {
        Some((_, IpAddr::V4(v4))) => Some(v4.to_string()),
        Some((_, IpAddr::V6(v6))) => Some(format!("[{v6}]")),
        None => {
            let name = hostname.trim_end_matches('.');
            (!name.is_empty()).then(|| name.to_string())
        }
    }
}

/// Ask `MainActivity` to hold or release the Wi-Fi multicast lock
///
/// The activity owns the lock so it can also release it when the app leaves
/// the screen and take it back on return
#[cfg(target_os = "android")]
fn set_multicast_wanted<R: Runtime>(app: &AppHandle<R>, wanted: bool) {
    use jni::objects::JValue;
    use tauri::Manager;

    let Some(window) = app.get_webview_window("main") else {
        tracing::warn!("no main window, multicast lock not changed");
        return;
    };

    let result = window.with_webview(move |webview| {
        webview.jni_handle().exec(move |env, activity, _webview| {
            let args = [JValue::Bool(u8::from(wanted))];
            if let Err(e) = env.call_method(activity, "setMulticastWanted", "(Z)V", &args) {
                // A thrown Java exception stays pending until cleared, and any
                // later JNI call would abort the app
                if env.exception_check().unwrap_or(false) {
                    let _ = env.exception_describe();
                    let _ = env.exception_clear();
                }
                tracing::warn!(error = %e, "failed to change the multicast lock");
            }
        });
    });

    if let Err(e) = result {
        tracing::warn!(error = %e, "failed to reach the webview for the multicast lock");
    }
}

/// Other platforms receive multicast without a lock
#[cfg(not(target_os = "android"))]
fn set_multicast_wanted<R: Runtime>(_app: &AppHandle<R>, _wanted: bool) {}

#[cfg(test)]
mod tests {
    use std::net::{Ipv4Addr, Ipv6Addr};

    use super::*;

    const FULLNAME: &str = "default-1a2b3c4d._beacon-gateway._tcp.local.";

    fn txt(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
            .collect()
    }

    fn full_txt() -> HashMap<String, String> {
        txt(&[
            ("version", "0.9.0"),
            ("device_id", "1a2b3c4d5e6f"),
            ("persona", "default"),
            ("voice", "true"),
            ("tls", "false"),
        ])
    }

    fn addrs(ips: &[IpAddr]) -> HashSet<IpAddr> {
        ips.iter().copied().collect()
    }

    #[test]
    fn maps_gateway_txt_records_to_payload() {
        let gateway = parse_gateway(
            FULLNAME,
            "laptop.local.",
            18790,
            &addrs(&[IpAddr::V4(Ipv4Addr::new(192, 0, 2, 10))]),
            &full_txt(),
        );

        assert_eq!(
            gateway,
            Some(GatewayFound {
                device_id: "1a2b3c4d5e6f".into(),
                name: "default-1a2b3c4d".into(),
                host: "192.0.2.10".into(),
                port: 18790,
                version: "0.9.0".into(),
                persona: "default".into(),
                voice: true,
                tls: false,
            })
        );
    }

    #[test]
    fn serializes_to_snake_case_payload() {
        let gateway = parse_gateway(
            FULLNAME,
            "laptop.local.",
            18790,
            &addrs(&[IpAddr::V4(Ipv4Addr::new(192, 0, 2, 11))]),
            &full_txt(),
        )
        .expect("gateway");

        let json = serde_json::to_value(&gateway).expect("json");
        assert_eq!(json["device_id"], "1a2b3c4d5e6f");
        assert_eq!(json["port"], 18790);
        assert_eq!(json["voice"], true);
        assert_eq!(json["tls"], false);
    }

    #[test]
    fn skips_service_without_device_id() {
        let mut records = full_txt();
        records.remove("device_id");
        let ips = addrs(&[IpAddr::V4(Ipv4Addr::new(192, 0, 2, 10))]);

        assert_eq!(
            parse_gateway(FULLNAME, "laptop.local.", 1, &ips, &records),
            None
        );

        records.insert("device_id".into(), "  ".into());
        assert_eq!(
            parse_gateway(FULLNAME, "laptop.local.", 1, &ips, &records),
            None
        );
    }

    #[test]
    fn defaults_missing_optional_records() {
        let gateway = parse_gateway(
            FULLNAME,
            "laptop.local.",
            18790,
            &addrs(&[IpAddr::V4(Ipv4Addr::new(192, 0, 2, 10))]),
            &txt(&[("device_id", "abc")]),
        )
        .expect("gateway");

        assert_eq!(gateway.version, UNKNOWN_VERSION);
        assert_eq!(gateway.persona, "");
        assert!(!gateway.voice);
        assert!(!gateway.tls);
    }

    #[test]
    fn reads_booleans_case_insensitively() {
        let records = txt(&[("device_id", "abc"), ("voice", "TRUE"), ("tls", "1")]);
        let gateway = parse_gateway(
            FULLNAME,
            "laptop.local.",
            443,
            &addrs(&[IpAddr::V4(Ipv4Addr::new(192, 0, 2, 10))]),
            &records,
        )
        .expect("gateway");

        assert!(gateway.voice);
        assert!(gateway.tls);
    }

    #[test]
    fn prefers_routable_ipv4_over_ipv6_and_link_local() {
        let ips = addrs(&[
            IpAddr::V6(Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1)),
            IpAddr::V6(Ipv6Addr::new(0xfe80, 0, 0, 0, 0, 0, 0, 1)),
            IpAddr::V4(Ipv4Addr::new(169, 254, 3, 4)),
            IpAddr::V4(Ipv4Addr::new(192, 0, 2, 10)),
        ]);

        assert_eq!(
            pick_host(&ips, "laptop.local.").as_deref(),
            Some("192.0.2.10")
        );
    }

    #[test]
    fn brackets_ipv6_when_no_ipv4() {
        let ips = addrs(&[
            IpAddr::V6(Ipv6Addr::new(0xfe80, 0, 0, 0, 0, 0, 0, 1)),
            IpAddr::V6(Ipv6Addr::new(0x2001, 0xdb8, 0, 0, 0, 0, 0, 1)),
        ]);

        assert_eq!(
            pick_host(&ips, "laptop.local.").as_deref(),
            Some("[2001:db8::1]")
        );
    }

    #[test]
    fn falls_back_to_hostname_without_usable_address() {
        let ips = addrs(&[
            IpAddr::V4(Ipv4Addr::LOCALHOST),
            IpAddr::V6(Ipv6Addr::new(0xfe80, 0, 0, 0, 0, 0, 0, 1)),
        ]);

        assert_eq!(
            pick_host(&ips, "laptop.local.").as_deref(),
            Some("laptop.local")
        );
        assert_eq!(pick_host(&HashSet::new(), ""), None);
    }

    #[test]
    fn uses_fullname_when_it_lacks_the_service_suffix() {
        let gateway = parse_gateway(
            "odd-name",
            "laptop.local.",
            1,
            &addrs(&[IpAddr::V4(Ipv4Addr::new(192, 0, 2, 10))]),
            &full_txt(),
        )
        .expect("gateway");

        assert_eq!(gateway.name, "odd-name");
    }
}
