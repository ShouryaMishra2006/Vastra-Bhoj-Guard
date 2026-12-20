export type SnowmanMood = 'eat' | 'dress' | 'help' | 'smile';

/** A tiny friendly snowman. No words — just a wave, a meal, or new clothes. */
export function SnowmanGuide({ mood = 'smile', className = '' }: { mood?: SnowmanMood; className?: string }) {
  return (
    <div className={`snowman-guide snowman-${mood} ${className}`} aria-hidden="true">
      <svg viewBox="0 0 120 130" fill="none" stroke="#000000" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        {mood === 'dress' && (
          <g className="snowman-outfits">
            <path d="M8 24 h26 l-4 22 H12 Z" fill="#ffffff" />
            <path d="M86 20 h26 l-4 22 H90 Z" fill="#ffffff" />
            <path d="M14 92 h22 v18 H14 Z M40 92 h22 v18 H40 Z" fill="#ffffff" />
          </g>
        )}
        {mood === 'eat' && (
          <g className="snowman-bowl">
            <path d="M34 96 h52 c0 16 -10 24 -26 24 s-26 -8 -26 -24 Z" fill="#ffffff" />
            <path d="M30 96 h60" />
            <path d="M52 84 c-5 -5 5 -9 0 -14" />
            <path d="M68 84 c-5 -5 5 -9 0 -14" />
          </g>
        )}
        <circle cx="60" cy="44" r="17" fill="#ffffff" />
        <circle cx="60" cy="86" r="25" fill="#ffffff" />
        <path d="M39 31 h42 l-6 -9 H45 Z" fill="#ffffff" />
        <path d="M42 31 h36" />
        <circle cx="54" cy="41" r="2" fill="#000000" stroke="none" />
        <circle cx="66" cy="41" r="2" fill="#000000" stroke="none" />
        <path className="snowman-nose" d="M60 46 l11 3 -11 3 Z" fill="#000000" stroke="none" />
        <path className="snowman-smile" d="M52 54 c5 6 11 6 16 0" />
        <path className="snowman-arm snowman-arm-left" d="M42 74 L18 58" />
        <path className="snowman-arm snowman-arm-right" d="M78 74 L102 58" />
        <path d="M38 86 h44" />
        <circle cx="60" cy="86" r="2.4" fill="#000000" stroke="none" />
        <circle cx="60" cy="97" r="2.4" fill="#000000" stroke="none" />
      </svg>
    </div>
  );
}
