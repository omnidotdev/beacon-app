import {
  PopoverContent,
  PopoverPositioner,
  PopoverRoot,
  PopoverTrigger,
} from "@omnidotdev/thornberry/popover";
import {
  SheetBackdrop,
  SheetContent,
  SheetPortal,
  SheetPositioner,
  SheetRoot,
  SheetTitle,
  SheetTrigger,
} from "@omnidotdev/thornberry/sheet";
import { ChevronDown } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { usePersona } from "@/hooks";
import PersonaAvatar from "./PersonaAvatar";
import PersonaList from "./PersonaList";

/** Below Tailwind's `md` breakpoint, where the sidebar becomes a drawer */
const MOBILE_QUERY = "(max-width: 767px)";

function subscribeToMobile(onChange: () => void) {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useIsMobile() {
  return useSyncExternalStore(
    subscribeToMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
}

const TRIGGER_CLASS =
  "flex min-w-0 items-center gap-2 rounded-full border border-transparent py-1 pr-2 pl-1 transition-colors hover:border-border hover:bg-surface-elevated focus-visible:border-primary focus-visible:outline-none";

/**
 * The active persona as a button that switches persona: a bottom sheet on
 * phones, a popover on larger screens
 */
function PersonaSwitcher({ className }: { className?: string }) {
  const { data: persona, isLoading } = usePersona();
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);

  if (isLoading) {
    return (
      <div
        className={`flex items-center gap-2 py-1 pr-2 pl-1 ${className ?? ""}`}
      >
        <div className="h-7 w-7 animate-pulse rounded-full bg-surface-elevated" />
        <div className="h-3.5 w-16 animate-pulse rounded bg-surface-elevated" />
      </div>
    );
  }

  const name = persona?.name ?? "Assistant";
  const label = (
    <>
      <PersonaAvatar
        id={persona?.id}
        name={name}
        avatar={persona?.avatar}
        size="sm"
      />
      <span className="truncate text-sm font-medium text-text">{name}</span>
      <ChevronDown
        size={14}
        aria-hidden
        className={`shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
      />
    </>
  );
  const triggerProps = {
    className: `${TRIGGER_CLASS} ${className ?? ""}`,
    "aria-label": `Persona: ${name}. Switch persona`,
    "data-persona-switcher": "",
  };
  const close = () => setOpen(false);

  if (isMobile) {
    return (
      <SheetRoot
        open={open}
        onOpenChange={(details) => setOpen(details.open)}
        lazyMount
        unmountOnExit
      >
        <SheetTrigger {...triggerProps}>{label}</SheetTrigger>
        <SheetPortal>
          <SheetBackdrop />
          <SheetPositioner>
            <SheetContent
              side="bottom"
              className="pb-safe rounded-t-2xl border-border px-3 pt-2"
            >
              <div
                aria-hidden
                className="mx-auto mb-3 h-1 w-10 rounded-full bg-border"
              />
              <SheetTitle className="mb-2 px-2 text-base">
                Choose a persona
              </SheetTitle>
              <div className="pb-3">
                <PersonaList onSelect={close} />
              </div>
            </SheetContent>
          </SheetPositioner>
        </SheetPortal>
      </SheetRoot>
    );
  }

  return (
    <PopoverRoot
      open={open}
      onOpenChange={(details) => setOpen(details.open)}
      positioning={{ placement: "bottom-start", strategy: "fixed" }}
      lazyMount
      unmountOnExit
    >
      <PopoverTrigger {...triggerProps}>{label}</PopoverTrigger>
      <PopoverPositioner>
        <PopoverContent className="w-72 rounded-xl border-border bg-background p-2 shadow-2xl">
          <PersonaList onSelect={close} />
        </PopoverContent>
      </PopoverPositioner>
    </PopoverRoot>
  );
}

export default PersonaSwitcher;
