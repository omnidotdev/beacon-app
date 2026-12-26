import { Loader2, RefreshCw } from "lucide-react";
import { RiTwitterXLine } from "react-icons/ri";
import { usePersona, usePersonas } from "@/hooks";
import { NO_PERSONA, NO_PERSONA_ID } from "@/lib/persona";
import PersonaAvatar from "./PersonaAvatar";

interface PersonaListProps {
  /** Called once a persona is picked, e.g. to close the menu it sits in */
  onSelect?: (personaId: string) => void;
}

/**
 * The personas to pick from, the no-persona mode first. Shared by every
 * persona picker (the sidebar card, the chat header), so they stay in step
 */
function PersonaList({ onSelect }: PersonaListProps) {
  const { data: persona } = usePersona();
  const {
    data: personas,
    isLoading,
    isError,
    refetch,
    switchPersona,
  } = usePersonas();

  const select = (personaId: string) => {
    switchPersona(personaId);
    onSelect?.(personaId);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 p-3 text-muted-foreground">
        <Loader2 size={16} className="animate-spin" />
        <span className="text-sm">Loading personas...</span>
      </div>
    );
  }

  if (isError || (!personas?.length && !persona)) {
    return (
      <div className="flex flex-col items-center gap-2 p-3 text-center">
        <p className="text-sm text-muted-foreground">Unable to load personas</p>
        <button
          type="button"
          onClick={() => refetch()}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-primary transition-colors hover:bg-primary/10"
        >
          <RefreshCw size={12} />
          Retry
        </button>
      </div>
    );
  }

  const choices =
    personas && personas.length > 0 ? personas : persona ? [persona] : [];

  return (
    <div>
      <PersonaOption
        id={NO_PERSONA_ID}
        name={NO_PERSONA.name}
        tagline={NO_PERSONA.tagline}
        selected={persona?.id === NO_PERSONA_ID}
        onSelect={select}
      />
      <div className="my-1 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
      {choices.map((p) => (
        <PersonaOption
          key={p.id}
          id={p.id}
          name={p.name}
          tagline={p.tagline}
          avatar={p.avatar}
          selected={p.id === persona?.id}
          onSelect={select}
        />
      ))}
      <div className="mt-1 px-2 pt-1">
        <div className="mb-2 h-px bg-gradient-to-r from-transparent via-primary/20 to-transparent" />
        <p className="text-center text-[11px] text-muted-foreground/60">
          More coming soon, including custom personas.{" "}
          <a
            href="https://x.com/omnidotdev"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-primary/60 transition-colors hover:text-primary"
          >
            Follow us on <RiTwitterXLine className="inline size-2.5" />
          </a>
        </p>
      </div>
    </div>
  );
}

function PersonaOption({
  id,
  name,
  tagline,
  avatar,
  selected,
  onSelect,
}: {
  id: string;
  name: string;
  tagline?: string | null;
  avatar?: string | null;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      data-persona-id={id}
      onClick={() => onSelect(id)}
      className={`flex w-full items-center gap-3 rounded-lg p-2 transition-colors ${
        selected ? "bg-primary/10" : "hover:bg-surface-elevated"
      }`}
    >
      <PersonaAvatar id={id} name={name} avatar={avatar} size="sm" />
      <div className="min-w-0 flex-1 text-left">
        <span className="block text-sm text-text">{name}</span>
        {tagline && (
          <span className="block text-xs text-muted-foreground">{tagline}</span>
        )}
      </div>
    </button>
  );
}

export default PersonaList;
