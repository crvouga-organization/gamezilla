import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const GaugeArt = /* @__PURE__ */ illustration('gauge', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.gold} />
    <circle cx="24" cy="24" r="17" fill={c.brandStrong} />
    <path
      d="M11 24H14M15 15L17 17M24 11V14M34 24H37"
      stroke={c.ivory}
      stroke-width="2"
    />
    <path d="M20 24L36 13L25 29Z" fill={c.red} />
    <circle cx="24" cy="26" r="3" fill={c.ivory} stroke="none" />
    <path d="M18 35H30" stroke={c.ivory} stroke-width="2.5" />
  </>
));
export const CompassArt = /* @__PURE__ */ illustration('compass', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.ochre} />
    <circle cx="24" cy="24" r="17" fill={c.accent} />
    <path d="M34 10L29 28L14 38L19 20Z" fill={c.ivory} />
    <path d="M34 10L29 28L19 20Z" fill={c.red} />
    <circle cx="24" cy="24" r="2" fill={c.ink} stroke="none" />
  </>
));
export const StatsArt = /* @__PURE__ */ illustration('bar-chart', () => (
  <>
    <rect x="4" y="28" width="11" height="15" rx="3" fill={c.orange} />
    <rect x="18" y="17" width="11" height="26" rx="3" fill={c.gold} />
    <rect x="32" y="5" width="11" height="38" rx="3" fill={c.brand} />
  </>
));
export const HeartArt = /* @__PURE__ */ illustration('heart', () => (
  <path
    d="M24 43C19 38 3 28 3 17C3 5 17 1 24 12C31 1 45 5 45 17C45 28 29 38 24 43Z"
    fill={c.red}
  />
));
export const BoltArt = /* @__PURE__ */ illustration('bolt', () => (
  <path d="M26 2L6 27H22L18 46L42 18H27L32 2Z" fill={c.gold} />
));
export const IdeaArt = /* @__PURE__ */ illustration('idea', () => (
  <>
    <path
      d="M17 33C17 27 9 26 9 17C9-2 39-2 39 17C39 26 31 27 31 33Z"
      fill={c.gold}
    />
    <path d="M24 32V21L18 16M24 21L30 16" stroke={c.ochre} stroke-width="3" />
    <rect x="17" y="32" width="14" height="8" rx="2" fill={c.mist} />
    <path d="M21 44H27" stroke={c.ink} stroke-width="3" />
  </>
));
export const TargetArt = /* @__PURE__ */ illustration('target', () => (
  <>
    <circle cx="22" cy="26" r="19" fill={c.red} />
    <circle cx="22" cy="26" r="13" fill={c.ivory} stroke="none" />
    <circle cx="22" cy="26" r="7" fill={c.red} stroke="none" />
    <path d="M22 26L41 7" stroke={c.ink} stroke-width="3" />
    <path d="M32 15V9L40 2V8H46L39 15Z" fill={c.accent} />
  </>
));
