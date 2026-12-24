import type { AuthStatus } from "@omnidotdev/providers/auth";
import {
  SessionRecoveryNotice,
  useIdentitySync,
} from "@omnidotdev/providers/react";
import {
  createFileRoute,
  redirect,
  useRouteContext,
  useRouter,
} from "@tanstack/react-router";
import { Layout } from "@/components";
import { useGatewayKeyPrompt } from "@/hooks/useGatewayKeyPrompt";
import { usePushedMessages } from "@/hooks/usePushedMessages";
import { followSignOut, followSwitch } from "@/lib/auth/followIdentity";
import type { Workspace } from "@/lib/context/workspace.context";
import { WorkspaceProvider } from "@/lib/context/workspace.context";
import { EventsProvider } from "@/providers/EventsProvider";
import { signOutLocal } from "@/server/functions/auth";

// Noop provider for client-side (main @omnidotdev/providers entry requires Node.js)
const eventsProvider = {
  async emit() {
    return {
      eventId: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
    };
  },
};

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context: { session, authEnabled }, location }) => {
    // Skip auth enforcement when sign-in is not configured (local/native mode).
    // The server reports this, since the client bundle carries no auth config
    if (!authEnabled) return;

    // A sign-in Omni ended (signed out and in again elsewhere) is restored in
    // place by the layout, rather than signed out here
    if (session?.authStatus === "ended") return;

    // Clean up zombie sessions (OAuth cookie without proper provisioning)
    if (session?.user && !session.accessToken) {
      await signOutLocal();
      throw redirect({ to: "/" });
    }

    // Redirect unauthenticated users to the landing page, keeping the page
    // they asked for (a shared chat link, say) to return to after sign-in
    if (!session?.accessToken) {
      throw redirect({ to: "/", search: { redirect: location.href } });
    }
  },
  component: AuthLayout,
});

function AuthLayout() {
  const router = useRouter();
  const { organizations, session, authBaseUrl } = useRouteContext({
    strict: false,
  }) as {
    organizations?: Workspace[];
    session?: {
      user?: { identityProviderId?: string | null };
      authStatus?: AuthStatus;
      idpSessionHash?: string;
    } | null;
    authBaseUrl?: string;
  };

  // Stay signed in as the same account as Omni (follow a switch or sign-out
  // made in another app), and restore a sign-in Omni ended, once across every
  // tab so tabs never race each other's sign-in
  const { recovery, signInAgain } = useIdentitySync({
    authBaseUrl,
    subject: session?.user?.identityProviderId,
    authStatus: session?.authStatus,
    idpSessionHash: session?.idpSessionHash,
    onSignedOut: followSignOut,
    onSwitched: followSwitch,
    recheck: () => router.invalidate(),
  });

  // Keep results delivered by scheduled runs, whichever page is open
  usePushedMessages();

  // A keyed gateway that refused its key asks for it again on Setup
  useGatewayKeyPrompt();

  // A sign-in that ended shows a short wait while it is restored, or a "Sign
  // in again" prompt, never an empty app
  if (recovery !== "idle") {
    return (
      <SessionRecoveryNotice
        recovery={recovery}
        onSignIn={signInAgain}
        className="mx-auto flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center"
        titleClassName="text-xl font-semibold"
        textClassName="text-sm text-muted-foreground"
        buttonClassName="mt-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground"
      />
    );
  }

  return (
    <EventsProvider provider={eventsProvider}>
      <WorkspaceProvider workspaces={organizations ?? []}>
        <Layout />
      </WorkspaceProvider>
    </EventsProvider>
  );
}
