import { appBuildId } from "@omnidotdev/thornberry/app-update-vite";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import viteTsConfigPaths from "vite-tsconfig-paths";

const host = process.env.TAURI_DEV_HOST;

/**
 * Vite configuration for the native (Tauri) app: a static single-page build
 * with no server. TanStack Start's SPA mode prerenders one HTML shell and
 * compiles server functions to client stubs, which the app never calls in
 * native mode (it talks to the user's own Beacon gateway instead).
 * @see https://tanstack.com/start/latest/docs/framework/react/guide/spa-mode
 */
export default defineConfig({
  plugins: [
    tanstackStart({ spa: { enabled: true } }),
    appBuildId(),
    viteTsConfigPaths({
      projects: ["./tsconfig.json"],
    }),
    tailwindcss(),
    viteReact(),
  ],
  resolve: {
    alias: {
      "@": "/src",
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  clearScreen: false,
  server: {
    port: Number(process.env.PORT) || 3000,
    strictPort: true,
    host: host || "0.0.0.0",
    hmr: host ? { protocol: "ws", host, port: 3001 } : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    // Android System WebView is Chromium; Apple platforms use WebKit
    target:
      process.env.TAURI_ENV_PLATFORM === "android" ? "chrome105" : "safari15",
    minify: process.env.TAURI_ENV_DEBUG ? false : "esbuild",
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
