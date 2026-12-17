// Subtle drifting aurora orbs + masked coordinate grid tinted by the active companion's glow.
export function Ambient() {
  return (
    <div className="ambient" aria-hidden="true">
      <div className="ambient-grid" />
      <div className="ambient-orb orb-a" />
      <div className="ambient-orb orb-b" />
      <div className="ambient-orb orb-c" />
      <div className="ambient-beam" />
    </div>
  );
}
