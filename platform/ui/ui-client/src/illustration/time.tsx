import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const CalendarArt = /* @__PURE__ */ illustration('calendar', () => (
  <>
    <rect x="4" y="8" width="40" height="36" rx="5" fill={c.ivory} />
    <path d="M4 19V13Q4 8 9 8H39Q44 8 44 13V19Z" fill={c.red} />
    <path d="M14 4V12M34 4V12" stroke={c.ink} stroke-width="4" />
    <path d="M16 30L22 36L33 24" stroke={c.pine} stroke-width="4" />
  </>
));
export const HistoryArt = /* @__PURE__ */ illustration('clock', () => (
  <>
    <rect x="4" y="37" width="40" height="6" rx="2" fill={c.wood} />
    <path d="M8 37V20A16 16 0 0 1 40 20V37Z" fill={c.ochre} />
    <circle cx="24" cy="21" r="13" fill={c.ivory} />
    <path d="M24 13V21L31 25" stroke={c.ink} stroke-width="2.7" />
  </>
));
export const TimeControlArt = /* @__PURE__ */ illustration('stopwatch', () => (
  <>
    <rect x="18" y="3" width="12" height="5" rx="1" fill={c.gold} />
    <path d="M24 7V14M36 14L40 10" stroke={c.ink} stroke-width="4" />
    <circle cx="24" cy="27" r="18" fill={c.gold} />
    <circle cx="24" cy="27" r="14" fill={c.teal} />
    <path d="M24 17V27L31 22" stroke={c.paper} stroke-width="3" />
    <circle cx="24" cy="27" r="2.4" fill={c.paper} stroke="none" />
  </>
));
export const HourglassArt = /* @__PURE__ */ illustration('hourglass', () => (
  <>
    <path
      d="M10 7H38Q38 19 28 24Q38 30 38 41H10Q10 30 20 24Q10 19 10 7Z"
      fill={c.mist}
    />
    <path d="M15 14H33L24 24ZM14 40L24 30L34 40Z" fill={c.gold} stroke="none" />
    <rect x="7" y="3" width="34" height="6" rx="2" fill={c.orange} />
    <rect x="7" y="39" width="34" height="6" rx="2" fill={c.orange} />
  </>
));
