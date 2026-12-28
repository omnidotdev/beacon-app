package dev.omni.beacon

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
  private val secureStore by lazy { SecureStore(applicationContext) }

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

  // Called over JNI from src-tauri/src/secure_storage.rs, and kept by name for R8
  @Keep fun secureGet(name: String): String? = secureStore.get(name)

  @Keep fun secureSet(name: String, value: String) = secureStore.set(name, value)

  @Keep fun secureDelete(name: String) = secureStore.delete(name)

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
          "s.setProperty('--safe-top','${top}px');" +
          "s.setProperty('--safe-bottom','${bottom}px');" +
          "s.setProperty('--keyboard-inset','${keyboard}px');" +
          "})(document.documentElement.style);" +
          "window.dispatchEvent(new Event('native-insets'));",
        null,
      )
      insets
    }
    ViewCompat.requestApplyInsets(webView)
  }
}
