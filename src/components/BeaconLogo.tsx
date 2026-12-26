/**
 * Beacon's mark, the synced catalog logo (`bun brand:sync`). Decorative: every
 * placement sits beside a name or inside a labeled control
 */
function BeaconLogo({ className }: { className?: string }) {
  return <img src="/brand/mark.svg" alt="" aria-hidden className={className} />;
}

export default BeaconLogo;
