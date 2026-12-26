import { isNative } from "@/lib/platform";
import { signOutLocal } from "@/server/functions/auth";

/**
 * Sign out from the application with federated logout
 *
 * Clears local session then redirects to IDP end_session_endpoint
 * to also clear the identity provider session
 */
const signOut = async () => {
  // The native app has no web sign-in to end
  if (isNative()) {
    window.location.href = "/";
    return;
  }

  const { idpLogoutUrl } = await signOutLocal();

  // Redirect to IDP for federated logout, or fallback to root
  // (auth guard redirects unauthenticated users to login)
  window.location.href = idpLogoutUrl ?? "/";
};

export default signOut;
