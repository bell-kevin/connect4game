import type { Player } from '../engine/rules.ts';

/**
 * The colors and shapes every drawn disc uses. Drawn once, at the top of the
 * page. Red carries a star and yellow a ring, so the two can be told apart
 * without relying on color.
 */
export function DiscShapes() {
  return (
    <svg width="0" height="0" className="shapes" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="red-face" cx="0.38" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ff6f6c" />
          <stop offset="0.45" stopColor="#ee3b44" />
          <stop offset="1" stopColor="#b91f30" />
        </radialGradient>
        <radialGradient id="yellow-face" cx="0.38" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffe27a" />
          <stop offset="0.45" stopColor="#ffc928" />
          <stop offset="1" stopColor="#de9400" />
        </radialGradient>
        <g id="disc-1">
          <circle r="46" fill="url(#red-face)" />
          <circle r="35" fill="none" stroke="#8f1424" strokeOpacity="0.45" strokeWidth="3.5" />
          <circle r="32.5" fill="none" stroke="#ffb3ae" strokeOpacity="0.45" strokeWidth="1.8" />
          <path
            d="M0-22 6.2-7.6 21.8-6.4 10 3.9 13.6 19.2 0 11 -13.6 19.2 -10 3.9 -21.8-6.4 -6.2-7.6Z"
            fill="#9c1728" fillOpacity="0.5" stroke="#ffc4bf" strokeOpacity="0.5" strokeWidth="1.6" strokeLinejoin="round"
          />
        </g>
        <g id="disc-2">
          <circle r="46" fill="url(#yellow-face)" />
          <circle r="35" fill="none" stroke="#a56a00" strokeOpacity="0.45" strokeWidth="3.5" />
          <circle r="32.5" fill="none" stroke="#fff3c4" strokeOpacity="0.6" strokeWidth="1.8" />
          <circle r="16" fill="none" stroke="#b67700" strokeOpacity="0.55" strokeWidth="7" />
          <circle r="11.6" fill="none" stroke="#fff6d2" strokeOpacity="0.55" strokeWidth="1.6" />
        </g>
      </defs>
    </svg>
  );
}

/** A small disc to put beside a name. */
export function DiscIcon({ player, className = '' }: { player: Player; className?: string }) {
  return (
    <svg className={`disc-icon ${className}`} viewBox="-48 -48 96 96" aria-hidden="true" focusable="false">
      <use href={`#disc-${player}`} />
    </svg>
  );
}
