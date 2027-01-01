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
      <path
        d="M13 15H27M13 23H27M13 31H23"
        stroke={c.brandDeep}
        stroke-width="3"
      />
    </g>
  </>
));
export const NotebookArt = /* @__PURE__ */ illustration('notebook', () => (
  <>
    <rect x="7" y="4" width="34" height="40" rx="4" fill={c.accent} />
    <rect x="11" y="7" width="26" height="33" rx="2" fill={c.ivory} />
    <path d="M4 12H12M4 23H12M4 34H12" stroke={c.ochre} stroke-width="4" />
    <path
      d="M18 16H31M18 24H31M18 32H26"
      stroke={c.brandDeep}
      stroke-width="3"
    />
  </>
));
export const ScrollArt = /* @__PURE__ */ illustration('scroll', () => (
  <>
    <path d="M9 5H38Q44 5 44 15H37V35Q37 43 30 43H9Z" fill={c.sand} />
    <path
      d="M14 5H38Q32 5 32 13V37Q32 43 26 43H9Q3 43 3 34H9V11Q9 5 14 5Z"
      fill={c.ivory}
    />
    <path
      d="M15 14H26M15 21H26M15 28H21"
      stroke={c.brandDeep}
      stroke-width="3"
    />
    <circle cx="34" cy="34" r="7" fill={c.red} />
  </>
));
export const ArchiveArt = /* @__PURE__ */ illustration('file-box', () => (
  <>
    <path d="M4 38V11Q4 6 9 6H20L24 11H39Q44 11 44 15V38Z" fill={c.ochre} />
    <rect x="9" y="14" width="30" height="21" rx="2" fill={c.accent} />
    <rect x="12" y="19" width="24" height="18" rx="2" fill={c.ivory} />
    <rect x="2" y="24" width="44" height="18" rx="4" fill={c.orange} />
    <rect x="17" y="29" width="14" height="6" rx="1" fill={c.ivory} />
  </>
));
export const BooksArt = /* @__PURE__ */ illustration('books', () => (
  <>
    <g transform="rotate(0 24 24)">
      <rect x="5" y="31" width="38" height="12" rx="3" fill={c.brand} />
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
      fill={c.accent}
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
