import BeaconLogo from "@/components/BeaconLogo";
import { NO_PERSONA_ID } from "@/lib/persona";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const sizeClasses = {
  sm: "h-7 w-7 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-12 w-12 text-base",
};

const logoSizes = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
};

interface PersonaAvatarProps {
  /** The no-persona mode shows the Beacon mark */
  id?: string;
  name: string;
  avatar?: string | null;
  size?: "sm" | "md" | "lg";
}

/** A persona's avatar, else its initials, on an opaque circle */
function PersonaAvatar({ id, name, avatar, size = "md" }: PersonaAvatarProps) {
  if (id === NO_PERSONA_ID) {
    return (
      <div
        className={`${sizeClasses[size]} flex shrink-0 items-center justify-center rounded-full bg-background bg-gradient-to-br from-primary/30 to-primary/10 text-primary`}
      >
        <BeaconLogo className={logoSizes[size]} />
      </div>
    );
  }

  if (avatar) {
    return (
      <img
        src={avatar}
        alt={name}
        className={`${sizeClasses[size]} shrink-0 rounded-full object-cover ring-2 ring-primary/20`}
      />
    );
  }

  return (
    <div
      className={`${sizeClasses[size]} flex shrink-0 items-center justify-center rounded-full bg-background bg-gradient-to-br from-primary/30 to-primary/10 font-semibold text-primary`}
    >
      {getInitials(name)}
    </div>
  );
}

export { getInitials };
export default PersonaAvatar;
