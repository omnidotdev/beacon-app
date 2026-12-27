<div align="center">

# Beacon App

Cross-platform app for Beacon

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE.md)

</div>

## Overview

Beacon App is the unified client for Beacon, supporting web, desktop, and mobile via React and Tauri.

## Features

- **Cross-Platform** - Web, desktop (Windows, macOS, Linux), and mobile (iOS, Android) via Tauri
- **Voice & Text** - Real-time chat with streaming and voice input
- **Persona Switching** - Switch between AI personas on the fly
- **AI Credits** - Managed AI billed against your personal workspace's AI credit balance
- **BYOK** - Bring your own API keys for LLM providers
- **Offline Support** - Local-first with IndexedDB via Dexie

## Prerequisites

- [Bun](https://bun.sh) 1.3+
- [Rust](https://rustup.rs) 1.85+ (for Tauri desktop/mobile)

## Development

```bash
# Web
bun i
bun dev

# Desktop
bun tauri dev

# Mobile
bun android:dev
bun ios:dev
```

## Billing

On the cloud deployment, Beacon bills the signed-in user's personal workspace, like every Omni product bills a workspace. Managed AI usage is metered by the Synapse gateway and charged against that workspace's AI credit balance (held in Aether, 1 credit = $0.01), and its plan sets Beacon's entitlements. Settings shows the personal workspace's plan and balance, read from beacon-gateway (`GET /api/billing/plan`) so it matches what the gateway enforces, with a Buy credits action; when the balance is empty, chat shows an out-of-credits notice. While Aether's card-verified free AI credits offer is live (`GET /card-verification/offer`, read through a server function), out-of-credits and paid-access notices, and Settings for a free workspace out of credits, also show "Add a card to unlock N free AI credits a month", linking to the account hub's AI tab for the personal workspace. A session that names no personal workspace is asked to sign in again (`reauth_required`), since Beacon never bills the user instead. Plans, entitlements, and prices use Beacon's own Aether app (`beacon`), which is fixed in code. Plans and credits are bought and managed on the Omni account hub (`VITE_ACCOUNT_URL`): Upgrade, Manage subscription, and Buy credits open the hub for the personal workspace, which runs checkout or the billing portal and returns to Settings. `VITE_BILLING_URL` (baked in `.env.production`) supplies the prices behind the Upgrade action.

## Brand Kit

The product logo, favicons, and app icons come from the Omni product catalog (omni-api owns every product logo), not from hand-kept files. `bun brand:sync` pulls the kit for the `productId` in `src/lib/config/app.config.ts` into `public/brand/` (and copies the favicon to `public/favicon.ico`). The output is committed, so builds never depend on the network.

Run it whenever the logo changes in the catalog, then commit `public/brand/` and `public/favicon.ico`:

```sh
bun brand:sync
```

It skips the download when the committed kit is already current. An unknown product or a network failure prints a warning and exits successfully, leaving the committed kit in place.

Native app icons are built from `src-tauri/icons/source`: the Beacon mark sized to the Android adaptive icon's safe zone as the foreground, a stone background, a monochrome layer for themed icons, and a rounded-square desktop icon. After changing an SVG there, render it to a 1024 px PNG (`rsvg-convert -w 1024 -h 1024 fg.svg -o fg.png`), then run `bun tauri icon src-tauri/icons/source/icon.json` to regenerate the desktop icons and the Android mipmaps in `src-tauri/gen/android`.

## Building

```bash
# Web (server-rendered)
bun run build

# Desktop
bun tauri build

# Android
bun tauri android build --apk
```

### Native app

The desktop and mobile apps ship a static single-page build with no server: `bun run build:spa` (`vite.config.tauri.ts`, TanStack Start in SPA mode) writes `dist/client`, which Tauri bundles. `bun tauri dev` / `bun android:dev` serve the same build with `bun run dev:spa`. The web build (`vite.config.ts`, with server rendering) is only for the hosted web app.

The native app runs in local gateway mode: it opens Setup to connect or pair your own Beacon gateway (found on the local network, entered by address, or scanned from a pairing code), then reopens it on later launches. Omni sign-in and plan prices come from the web app's server, so they are off in the native app. Attachments work everywhere: the native app prepares them on the device (`src/lib/chat/prepareLocalAttachments.ts`) with the same limits as the web app.

A reply does not depend on the connection that asked for it. The gateway finishes it either way, and the app asks for it again when it reconnects, returns to the screen, or reopens the conversation, on web, desktop and mobile alike.

A gateway on your network is usually plain `http://`. Android allows cleartext traffic (`src-tauri/gen/android/app/src/main/res/xml/network_security_config.xml`), and the app itself sends plain http only to local addresses: loopback, private and link-local IPs, single-label names, and local domains such as `.local`. Any other gateway needs an `https://` address.

On Android 17 and later the app asks for local network access on launch, which it needs to reach a gateway on your network.

Setup finds gateways on your network on its own: the app browses mDNS for `_beacon-gateway._tcp`, the service a gateway advertises, and lists each one it finds as "Auto-discovered" (`src-tauri/src/mdns.rs`). On Android it holds a Wi-Fi multicast lock (`CHANGE_WIFI_MULTICAST_STATE`) only while Setup is searching and the app is on screen, since most phones drop mDNS replies without one.

`src-tauri/gen/android` is committed. After `tauri android init`, run `bun android:patch` (`scripts/patchAndroidMainActivity.ts`) and commit the result: it rewrites `MainActivity.kt` to ask for local network access, hold the multicast lock while discovery runs (and declares `CHANGE_WIFI_MULTICAST_STATE` in the manifest), mark the page hidden while the app is in the background, and publish the real status bar, navigation bar and keyboard heights as `--safe-top`, `--safe-bottom` and `--keyboard-inset` (the Android WebView does not report them through `env(safe-area-inset-*)`). The layout pads by these with the `pt-safe`, `pb-safe` and `pb-safe-keyboard` utilities in `src/index.css`.

## License

The code in this repository is licensed under Apache 2.0, &copy; [Omni LLC](https://omni.dev). See [LICENSE.md](LICENSE.md) for more information.
