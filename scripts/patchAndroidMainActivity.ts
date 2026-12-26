#!/usr/bin/env bun
/**
 * Patch the generated Android MainActivity with four fixes the stock Tauri
 * activity lacks.
 *
 * 1. Background visibility. Android keeps the WebView "visible" while the
 *    activity is stopped, so `document.visibilitychange` never fires when the
 *    app goes to the background. Anything keyed on it (applying a downloaded
 *    web update while hidden, pausing timers, flushing state) silently never
 *    runs on Android. Calling `WebView.onPause()` on stop and `onResume()` on
 *    start marks the page hidden without stopping JS. Hooked on stop/start, not
 *    pause/resume, so a dialog or the recents peek does not count as leaving
 *
 * 2. Exact system-bar insets. The app is edge-to-edge, and the Android WebView
 *    derives `env(safe-area-inset-*)` from the display cutout, not the status
 *    and navigation bars, so CSS alone cannot keep content out from under them.
 *    The activity measures the real bars and the on-screen keyboard and sets
 *    `--safe-top`, `--safe-bottom` and `--keyboard-inset` on <html>, then fires
 *    a `native-insets` event. Edge-to-edge Android also ignores `adjustResize`
 *    and the web `visualViewport` does not report the keyboard, so
 *    `--keyboard-inset` is how fixed bottom UI lifts above it. The web side
 *    (src/lib/nativeInsets.ts) keeps the bar values across page reloads
 *
 * 3. Local network access. From Android 17 an app needs the runtime
 *    ACCESS_LOCAL_NETWORK permission (declared in AndroidManifest.xml) to reach
 *    devices on the home network, and the user's Beacon gateway is one. The
 *    activity asks for it on launch rather than letting the first connection
 *    hang
 *
 * 4. Multicast lock. Wi-Fi drivers drop multicast packets unless an app holds
 *    a WifiManager.MulticastLock, so mDNS gateway discovery would see nothing
 *    on most phones. The Rust browse (src-tauri/src/mdns.rs) calls
 *    `setMulticastWanted` over JNI when it starts and stops; the activity holds
 *    the lock only while a browse is wanted and the app is on screen. It needs
 *    CHANGE_WIFI_MULTICAST_STATE, which this script also makes sure the
 *    manifest declares
 *
 * Beacon commits gen/android, so run this (`bun android:patch`) after any
 * `tauri android init` and commit the result. Idempotent: it rewrites
 * MainActivity.kt to a known-good form derived from the existing package, so
 * re-running, or running on a fresh init, is safe
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ANDROID = "src-tauri/gen/android";

// gen/android is absent until `tauri android init` has run; nothing to patch
let mainActivityPath: string;
try {
  const glob = new Bun.Glob("app/src/main/java/**/MainActivity.kt");
  const match = [...glob.scanSync({ cwd: ANDROID })][0];
  if (!match) {
    console.warn("MainActivity.kt not found under gen/android, skipping patch");
    process.exit(0);
  }
  mainActivityPath = join(ANDROID, match);
} catch {
  console.warn("gen/android not present, skipping MainActivity patch");
  process.exit(0);
}

const existing = readFileSync(mainActivityPath, "utf8");
const pkg = existing.match(/^package\s+([\w.]+)/m)?.[1];
if (!pkg) {
  throw new Error(`Could not read package from ${mainActivityPath}`);
}

const patched = `package ${pkg}

import android.content.Context
import android.content.pm.PackageManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.annotation.Keep
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/** Permission Android 17 requires before an app may reach devices on the home network */
private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"

/** Android 17 (API 37) */
private const val LOCAL_NETWORK_SDK = 37

class MainActivity : TauriActivity() {
  private var appWebView: WebView? = null
  private var multicastLock: WifiManager.MulticastLock? = null
  private var multicastWanted = false

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)

    // The user's gateway is on the home network, so ask up front rather than
    // let the first connection hang
    if (Build.VERSION.SDK_INT >= LOCAL_NETWORK_SDK &&
      checkSelfPermission(LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED
    ) {
      requestPermissions(arrayOf(LOCAL_NETWORK), 0)
    }
  }

  // Tell the page when the app leaves and returns to the screen, so document
  // visibilitychange fires. WebView.onPause marks the page hidden without
  // stopping JS. Stop/start rather than pause/resume, so a dialog or the
  // recents peek does not count as leaving
  override fun onStart() {
    super.onStart()
    appWebView?.onResume()
    if (multicastWanted) acquireMulticastLock()
  }

  override fun onStop() {
    appWebView?.onPause()
    releaseMulticastLock()
    super.onStop()
  }

  // Called over JNI from src-tauri/src/mdns.rs, on the main thread, when local
  // network discovery starts or stops. Wi-Fi drops mDNS replies unless the app
  // holds a multicast lock. Kept by name for R8, since only native code calls it
  @Keep
  fun setMulticastWanted(wanted: Boolean) {
    multicastWanted = wanted
    if (wanted) acquireMulticastLock() else releaseMulticastLock()
  }

  private fun acquireMulticastLock() {
    try {
      val lock = multicastLock
        ?: (applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)
          ?.createMulticastLock("beacon-mdns")
          ?.apply { setReferenceCounted(false) }
          ?.also { multicastLock = it }
        ?: return
      if (!lock.isHeld) {
        lock.acquire()
        Log.i("Beacon", "multicast lock held for gateway discovery")
      }
    } catch (e: RuntimeException) {
      // Discovery still works on networks that pass multicast without a lock
      Log.w("Beacon", "could not hold the multicast lock", e)
    }
  }

  private fun releaseMulticastLock() {
    multicastLock?.takeIf { it.isHeld }?.let {
      it.release()
      Log.i("Beacon", "multicast lock released")
    }
  }

  // Publish the exact status-bar (top), nav-bar or gesture-pill (bottom) and
  // keyboard insets as CSS vars. The WebView reports env(safe-area-inset-*)
  // from the display cutout only, so the page cannot read these itself.
  // Re-fires on rotation, navigation-mode change and keyboard show/hide
  override fun onWebViewCreate(webView: WebView) {
    appWebView = webView
    ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
      val density = resources.displayMetrics.density
      val top = (bars.top / density).toInt()
      val bottom = (bars.bottom / density).toInt()
      // The full IME inset, measured from the true screen bottom (under the
      // nav bar), so UI fixed at bottom:0 rises all the way to the keyboard
      val keyboard = (ime.bottom / density).toInt()
      webView.evaluateJavascript(
        "(function(s){" +
          "s.setProperty('--safe-top','\${top}px');" +
          "s.setProperty('--safe-bottom','\${bottom}px');" +
          "s.setProperty('--keyboard-inset','\${keyboard}px');" +
          "})(document.documentElement.style);" +
          "window.dispatchEvent(new Event('native-insets'));",
        null,
      )
      insets
    }
    ViewCompat.requestApplyInsets(webView)
  }
}
`;

if (existing === patched) {
  console.warn("MainActivity.kt is already patched, nothing to do");
} else {
  writeFileSync(mainActivityPath, patched);
  console.warn(
    `Patched ${mainActivityPath} (visibility, native insets, local network, multicast lock)`,
  );
}

// The multicast lock throws without this permission, so make sure a fresh
// `tauri android init` manifest declares it
const manifestPath = join(ANDROID, "app/src/main/AndroidManifest.xml");
const MULTICAST = "android.permission.CHANGE_WIFI_MULTICAST_STATE";
const manifest = readFileSync(manifestPath, "utf8");
if (manifest.includes(MULTICAST)) {
  console.warn("AndroidManifest.xml already declares the multicast permission");
} else {
  const internet = '<uses-permission android:name="android.permission.INTERNET" />';
  if (!manifest.includes(internet)) {
    throw new Error(`Could not find the INTERNET permission in ${manifestPath}`);
  }
  writeFileSync(
    manifestPath,
    manifest.replace(
      internet,
      `${internet}\n    <!-- Receive mDNS replies while looking for a gateway on the network -->\n    <uses-permission android:name="${MULTICAST}" />`,
    ),
  );
  console.warn(`Added ${MULTICAST} to ${manifestPath}`);
}
