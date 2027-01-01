import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const PencilArt = /* @__PURE__ */ illustration('pencil', () => (
  <>
    <g transform="rotate(39 24 24)">
      <rect x="17" y="3" width="14" height="32" rx="3" fill={c.gold} />
      <rect x="17" y="2" width="14" height="8" rx="2" fill={c.red} />
      <rect x="17" y="10" width="14" height="5" rx="0" fill={c.mist} />
      <path d="M17 34L24 46L31 34Z" fill={c.ivory} />
      <path d="M21 41H27L24 46Z" fill={c.ink} stroke="none" />
      <path d="M22 18V31" stroke={c.ochre} stroke-width="2" />
    </g>
  </>
));
export const PagesArt = /* @__PURE__ */ illustration('pages', () => (
  <>
    <g transform="rotate(10 24 24)">
      <rect x="13" y="6" width="27" height="35" rx="3" fill={c.mist} />
    </g>
    <g transform="rotate(-9 24 24)">
      <rect x="7" y="6" width="27" height="35" rx="3" fill={c.ivory} />
      <path d="M13 15H27M13 23H27M13 31H23" stroke={c.pine} stroke-width="3" />
    </g>
  </>
));
export const NotebookArt = /* @__PURE__ */ illustration('notebook', () => (
  <>
    <rect x="7" y="4" width="34" height="40" rx="4" fill={c.teal} />
    <rect x="11" y="7" width="26" height="33" rx="2" fill={c.ivory} />
    <path d="M4 12H12M4 23H12M4 34H12" stroke={c.ochre} stroke-width="4" />
    <path d="M18 16H31M18 24H31M18 32H26" stroke={c.pine} stroke-width="3" />
  </>
));
export const ScrollArt = /* @__PURE__ */ illustration('scroll', () => (
  <>
    <path d="M9 5H38Q44 5 44 15H37V35Q37 43 30 43H9Z" fill={c.sand} />
    <path
      d="M14 5H38Q32 5 32 13V37Q32 43 26 43H9Q3 43 3 34H9V11Q9 5 14 5Z"
      fill={c.ivory}
    />
    <path d="M15 14H26M15 21H26M15 28H21" stroke={c.pine} stroke-width="3" />
    <circle cx="34" cy="34" r="7" fill={c.red} />
  </>
));
export const ArchiveArt = /* @__PURE__ */ illustration('file-box', () => (
  <>
    <path d="M4 38V11Q4 6 9 6H20L24 11H39Q44 11 44 15V38Z" fill={c.ochre} />
    <rect x="9" y="14" width="30" height="21" rx="2" fill={c.teal} />
    <rect x="12" y="19" width="24" height="18" rx="2" fill={c.ivory} />
    <rect x="2" y="24" width="44" height="18" rx="4" fill={c.orange} />
    <rect x="17" y="29" width="14" height="6" rx="1" fill={c.ivory} />
  </>
));
export const BooksArt = /* @__PURE__ */ illustration('books', () => (
  <>
    <g transform="rotate(0 24 24)">
      <rect x="5" y="31" width="38" height="12" rx="3" fill={c.green} />
      <rect
        x="13"
        y="34"
        width="29"
        height="6"
        rx="1"
        fill={c.ivory}
        stroke="none"
      />
    </g>
    <g transform="rotate(-5 24 24)">
      <rect x="5" y="18" width="38" height="12" rx="3" fill={c.red} />
      <rect
        x="13"
        y="21"
        width="29"
        height="6"
        rx="1"
        fill={c.ivory}
        stroke="none"
      />
    </g>
    <g transform="rotate(4 24 24)">
      <rect x="5" y="5" width="38" height="12" rx="3" fill={c.blue} />
      <rect
        x="13"
        y="8"
        width="29"
        height="6"
        rx="1"
        fill={c.ivory}
        stroke="none"
      />
    </g>
  </>
));
export const RulesArt = /* @__PURE__ */ illustration('open-book', () => (
  <>
    <path
      d="M3 11Q15 7 24 13Q33 7 45 11V41Q34 37 24 43Q14 37 3 41Z"
      fill={c.teal}
    />
    <path
      d="M6 6Q14 4 24 10Q34 4 42 6V36Q34 34 24 40Q14 34 6 36Z"
      fill={c.ivory}
    />
    <path d="M24 10V40" stroke={c.ink} stroke-width="2" />
    <path
      d="M11 15L19 17M11 22L19 24M29 17L37 15M29 24L37 22"
      stroke={c.wood}
      stroke-width="2"
    />
    <path d="M30 29H36V44L33 41L30 44Z" fill={c.red} stroke="none" />
  </>
));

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

export const GaugeArt = /* @__PURE__ */ illustration('gauge', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.gold} />
    <circle cx="24" cy="24" r="17" fill={c.lagoon} />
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
    <circle cx="24" cy="24" r="17" fill={c.teal} />
    <path d="M34 10L29 28L14 38L19 20Z" fill={c.ivory} />
    <path d="M34 10L29 28L19 20Z" fill={c.red} />
    <circle cx="24" cy="24" r="2" fill={c.ink} stroke="none" />
  </>
));
export const StatsArt = /* @__PURE__ */ illustration('bar-chart', () => (
  <>
    <rect x="4" y="28" width="11" height="15" rx="3" fill={c.orange} />
    <rect x="18" y="17" width="11" height="26" rx="3" fill={c.gold} />
    <rect x="32" y="5" width="11" height="38" rx="3" fill={c.green} />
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
    <path d="M32 15V9L40 2V8H46L39 15Z" fill={c.teal} />
  </>
));
