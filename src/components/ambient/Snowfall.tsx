const FLAKES = Array.from({ length: 46 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: (i % 11) * -1.7,
  duration: 9 + (i % 7) * 1.6,
  size: 3 + (i % 5),
  drift: (i % 9) - 4,
}));

/** Quiet falling snow behind every page. No text, no interaction. */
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
              '--drift': `${flake.drift * 14}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
