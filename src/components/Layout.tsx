import { LogoLockup } from "@omnidotdev/thornberry/logo-lockup";
import { GLOBAL_HOTKEYS, useHotkey } from "@omnidotdev/thornberry/use-hotkeys";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { useState } from "react";
import PersonaSwitcher from "./personas/PersonaSwitcher";
import Sidebar from "./Sidebar";

function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  // The chat's persona switcher lives in the phone header
  const onChat = pathname === "/chat";

  // `B` collapses the desktop rail, or opens and closes the mobile drawer
  useHotkey(GLOBAL_HOTKEYS.toggleSidebar, () => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      setSidebarCollapsed((collapsed) => !collapsed);
    } else {
      setSidebarOpen((open) => !open);
    }
  });

  return (
    <div className="pb-safe-keyboard relative flex h-dvh w-full overflow-hidden">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <button
          type="button"
          className="absolute inset-0 z-40 bg-black/60 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close menu"
        />
      )}

      {/* Sidebar */}
      <Sidebar
        isOpen={sidebarOpen}
        isCollapsed={sidebarCollapsed}
        onClose={() => setSidebarOpen(false)}
      />

      <main className="flex flex-1 flex-col overflow-hidden md:pt-safe">
        {/* Mobile header */}
        <header className="glass-panel pt-safe box-content flex h-14 items-center justify-between gap-2 border-b border-border/50 px-4 md:hidden">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2 transition-all hover:drop-shadow-[0_0_8px_var(--color-primary)] active:scale-95"
          >
            {/* Mark defaults to the synced catalog logo at /brand/mark.svg (`bun brand:sync`) */}
            <LogoLockup name="Beacon" />
            {/* Room for the persona switcher in chat; the drawer still shows it */}
            {!onChat && (
              <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-shimmer">
                Early Access
              </span>
            )}
          </Link>
          {onChat && <PersonaSwitcher className="ml-auto max-w-48" />}
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="btn-icon -mr-1 shrink-0 p-2"
            aria-label={sidebarOpen ? "Close menu" : "Open menu"}
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </header>

        <Outlet />
      </main>
    </div>
  );
}

export default Layout;
