import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const SettingsArt = /* @__PURE__ */ illustration('gear', () => (
  <>
    <path
      d="M19 3H29L30 9L34 11L39 9L45 18L40 22V26L45 30L39 39L33 37L30 39L29 45H19L18 39L14 37L9 39L3 30L8 26V22L3 18L9 9L14 11L18 9Z"
      fill={c.accent}
    />
    <circle cx="24" cy="24" r="10" fill={c.gold} />
    <circle cx="24" cy="24" r="5" fill={c.ink} />
  </>
));
export const SlidersArt = /* @__PURE__ */ illustration('sliders', () => (
  <>
    <path
      d="M5 11H43M5 24H43M5 37H43"
      stroke={c.brandStrong}
      stroke-width="5"
    />
    <circle cx="32" cy="11" r="5.5" fill={c.gold} />
    <circle cx="15" cy="24" r="5.5" fill={c.orange} />
    <circle cx="28" cy="37" r="5.5" fill={c.gold} />
  </>
));
export const MixerArt = /* @__PURE__ */ illustration('mixer', () => (
  <>
    <rect x="3" y="4" width="42" height="40" rx="6" fill={c.accent} />
    <path d="M13 12V36M24 12V36M35 12V36" stroke={c.ink} stroke-width="2.5" />
    <rect x="8" y="15" width="10" height="6" rx="2" fill={c.gold} />
    <rect x="19" y="27" width="10" height="6" rx="2" fill={c.gold} />
    <rect x="30" y="20" width="10" height="6" rx="2" fill={c.gold} />
  </>
));
export const MoonArt = /* @__PURE__ */ illustration('moon', () => (
  <path d="M29 4A20 20 0 1 0 44 30A16 16 0 0 1 29 4Z" fill={c.gold} />
));
export const SunArt = /* @__PURE__ */ illustration('sun', () => (
  <>
    <g transform="rotate(0 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(45 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(90 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(135 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(180 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(225 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(270 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(315 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <circle cx="24" cy="24" r="12" fill={c.gold} />
  </>
));
export const ThemeArt = /* @__PURE__ */ illustration('palette', () => (
  <>
    <path
      d="M24 4C-5 4-2 45 23 44Q33 44 30 36Q26 28 36 28C54 28 43 4 24 4Z"
      fill={c.sand}
    />
    <circle cx="14" cy="15" r="4" fill={c.red} stroke="none" />
    <circle cx="25" cy="11" r="4" fill={c.gold} stroke="none" />
    <circle cx="35" cy="17" r="4" fill={c.brand} stroke="none" />
    <circle cx="10" cy="25" r="4" fill={c.blue} stroke="none" />
    <circle cx="17" cy="34" r="4" fill={c.brandStrong} stroke="none" />
  </>
));
