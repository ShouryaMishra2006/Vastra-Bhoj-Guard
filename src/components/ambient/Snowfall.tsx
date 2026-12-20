const FLAKES = Array.from({ length: 42 }, (_, i) => {
  const layer = i % 3; // 0 = far, 1 = mid, 2 = near
  return {
    left: (i * 37 + 11) % 100,
    delay: (i % 12) * -1.8,
    duration: layer === 0 ? 18 + (i % 5) * 2 : layer === 1 ? 13 + (i % 4) * 1.5 : 9 + (i % 4) * 1.2,
    size: layer === 0 ? 2 : layer === 1 ? 3 : 4,
    opacity: layer === 0 ? 0.06 : layer === 1 ? 0.09 : 0.13,
    drift: ((i % 7) - 3) * (layer === 2 ? 16 : 10),
  };
});

/** Subtle 3-layer monochrome snowfall behind every page. */
export function Snowfall() {
  return (
    <div className="snowfall" aria-hidden="true">
      {FLAKES.map((flake, i) => (
        <span
          key={i}
          className="snowflake"
          style={
            {
              left: `${flake.left}%`,
              animationDelay: `${flake.delay}s`,
              animationDuration: `${flake.duration}s`,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              opacity: flake.opacity,
              '--drift': `${flake.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
