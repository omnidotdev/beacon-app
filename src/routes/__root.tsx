import outfit400 from "@fontsource/outfit/files/outfit-latin-400-normal.woff2?url";
import outfit500 from "@fontsource/outfit/files/outfit-latin-500-normal.woff2?url";
import outfit600 from "@fontsource/outfit/files/outfit-latin-600-normal.woff2?url";
import { useSessionRefresh } from "@omnidotdev/providers/react";
import { jsonLdScript } from "@omnidotdev/providers/seo";
import { AppUpdateNotice } from "@omnidotdev/thornberry/app-update";
import { TanStackDevtools } from "@tanstack/react-devtools";
import type { QueryClient } from "@tanstack/react-query";
import { ReactQueryDevtoolsPanel } from "@tanstack/react-query-devtools";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useRouteContext,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { type PropsWithChildren, useEffect } from "react";
import { Toaster } from "sonner";
import CommandPalette from "@/components/CommandPalette";
import LandscapeGate from "@/components/LandscapeGate";
import { DefaultCatchBoundary, NotFound } from "@/components/layout";
import { ApiProvider } from "@/hooks";
import appCss from "@/index.css?url";
import type { PersonaInfo } from "@/lib/api";
import app from "@/lib/config/app.config";
import { isDevEnv } from "@/lib/config/env.config";
import { syncNativeInsets } from "@/lib/nativeInsets";
import { isNative } from "@/lib/platform";
import createMetaTags from "@/lib/util/createMetaTags";
import { fetchSession } from "@/server/functions/auth";

const organizationSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: app.name,
  url: app.links.website,
  description: app.description,
  applicationCategory: "CommunicationApplication",
  operatingSystem: "Windows, macOS, Linux",
  author: {
    "@type": "Organization",
    name: "Omni",
    url: "https://omni.dev",
  },
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
};

interface RouterContext {
  queryClient: QueryClient;
  session?: Awaited<ReturnType<typeof fetchSession>>["session"] | null;
  authEnabled?: boolean;
  authBaseUrl?: string;
  persona?: PersonaInfo | null;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async () => {
    // In Tauri mode, server functions are not available
    // Auth is handled differently (or not at all for local mode)
    if (isNative()) {
      return { session: null, organizations: [], authEnabled: false };
    }

    try {
      const { session, organizations, authEnabled, authBaseUrl, persona } =
        await fetchSession();

      return { session, organizations, authEnabled, authBaseUrl, persona };
    } catch {
      // Server function failed, likely in Tauri mode
      return { session: null, organizations: [], authEnabled: false };
    }
  },
  head: () => {
    const { meta, links } = createMetaTags();
    return {
      meta: [
        { charSet: "utf-8" },
        {
          name: "viewport",
          content:
            "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
        },
        { name: "theme-color", content: "#0f172a" },
        ...meta,
      ],
      links: [
        { rel: "stylesheet", href: appCss },
        // The weights above the fold, fetched with the stylesheet rather than
        // after it, so first paint is already in Outfit
        ...[outfit400, outfit500, outfit600].map((href) => ({
          rel: "preload",
          href,
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous" as const,
        })),
        // Icons come from the synced catalog brand kit (`bun brand:sync`)
        { rel: "icon", type: "image/svg+xml", href: "/brand/mark.svg" },
        // .ico fallback for surfaces that don't read SVG favicons (link previews, iMessage)
        { rel: "icon", href: "/brand/favicon.ico", sizes: "any" },
        {
          rel: "apple-touch-icon",
          sizes: "180x180",
          href: "/brand/apple-touch-icon.png",
        },
        ...links,
      ],
      scripts: [jsonLdScript(organizationSchema)],
    };
  },
  errorComponent: DefaultCatchBoundary,
  // Render 404s in-shell: a thrown `notFound()` renders here inside RootDocument
  // (globals + layout), not as a bare unstyled page. Pairs with the router's
  // `defaultNotFoundComponent` for unmatched routes.
  notFoundComponent: () => <NotFound />,
  component: RootComponent,
});

/**
 * Renew the web sign-in. The native app has no server to ask (it talks to the
 * user's own gateway), so there it does nothing
 */
const refreshSession = () => (isNative() ? undefined : fetchSession());

function RootComponent() {
  // Keep the OAuth access token fresh while the user is idle
  useSessionRefresh(refreshSession);

  // Keep the Android shell's measured system-bar insets across reloads, so the
  // layout does not slide under the bars until the shell measures again
  useEffect(() => {
    if (!isNative() || !/Android/i.test(navigator.userAgent)) return;

    return syncNativeInsets(document.documentElement);
  }, []);

  const { session } = useRouteContext({ from: "__root__" });

  return (
    <RootDocument>
      <ApiProvider accessToken={session?.accessToken}>
        <Outlet />
      </ApiProvider>
    </RootDocument>
  );
}

function RootDocument({ children }: PropsWithChildren) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: blocking script to prevent theme flash
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem("beacon-theme");if(t==="light")document.documentElement.classList.remove("dark")}catch(e){}})()`,
          }}
        />
      </head>

      <body>
        <LandscapeGate />
        <CommandPalette />
        {children}
        <Toaster position="bottom-center" richColors />
        {/* Pick up a new deploy in a tab left open across it */}
        <AppUpdateNotice
          product="Beacon"
          build={import.meta.env.VITE_BUILD_ID}
        />

        {isDevEnv && (
          <TanStackDevtools
            config={{ triggerHidden: true }}
            plugins={[
              {
                name: "TanStack Router",
                render: <TanStackRouterDevtoolsPanel />,
              },
              {
                name: "TanStack Query",
                render: <ReactQueryDevtoolsPanel />,
              },
            ]}
          />
        )}

        <Scripts />
      </body>
    </html>
  );
}
