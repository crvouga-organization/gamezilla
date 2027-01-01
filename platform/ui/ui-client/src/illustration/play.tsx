import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const FriendsArt = /* @__PURE__ */ illustration('handshake', () => (
  <>
    <path d="M5 25L15 12L28 14L41 28L30 40L18 39Z" fill={c.sand} />
    <path
      d="M12 17L19 12Q22 11 26 14L40 28Q43 33 38 34Q38 38 34 38Q33 42 28 41L14 31L7 26Z"
      fill={c.ivory}
    />
    <path
      d="M40 18L32 12Q27 10 23 13L16 21Q16 27 22 24L27 21L38 30L43 24Z"
      fill={c.sand}
    />
    <path d="M38 34L32 29M34 38L28 33" stroke={c.wood} stroke-width="2" />
    <path d="M2 12L10 7L18 16L8 30L2 26Z" fill={c.brand} />
    <path d="M46 12L38 7L30 16L40 29L46 25Z" fill={c.accent} />
  </>
));
export const MatchmakingArt = /* @__PURE__ */ illustration('swords', () => (
  <>
    <g transform="translate(48 0) scale(-1 1)">
      <path d="M7 4L15 6L37 30L31 36L6 13L4 4Z" fill={c.mist} />
      <path d="M7 7L34 33L31 35L8 13Z" fill={c.slate} stroke="none" />
      <path d="M33 32L43 42" stroke={c.ink} stroke-width="7" />
      <path d="M34 33L43 42" stroke={c.brand} stroke-width="4" />
      <path d="M25 38L38 25" stroke={c.ink} stroke-width="7" />
      <path d="M25 38L38 25" stroke={c.gold} stroke-width="4" />
    </g>
    <g transform="translate(0)">
      <path d="M7 4L15 6L37 30L31 36L6 13L4 4Z" fill={c.mist} />
      <path d="M7 7L34 33L31 35L8 13Z" fill={c.slate} stroke="none" />
      <path d="M33 32L43 42" stroke={c.ink} stroke-width="7" />
      <path d="M34 33L43 42" stroke={c.accent} stroke-width="4" />
      <path d="M25 38L38 25" stroke={c.ink} stroke-width="7" />
      <path d="M25 38L38 25" stroke={c.gold} stroke-width="4" />
    </g>
  </>
));
export const PuzzleArt = /* @__PURE__ */ illustration('puzzle-piece', () => (
  <>
    <g transform="rotate(-12 24 24)">
      <path
        d="M6 11H17Q14 3 22 3Q29 3 27 11H38V22Q46 19 46 27Q46 34 38 32V42H27Q30 34 22 34Q14 34 17 42H6V31Q14 34 14 26Q14 19 6 22Z"
        fill={c.brand}
      />
    </g>
  </>
));
export const BoardArt = /* @__PURE__ */ illustration('game-board', () => (
  <g transform="rotate(-7 24 24)">
    <rect x="5" y="5" width="38" height="38" rx="5" fill={c.brandDeep} />
    <path d="M12 14H35V24H13V34H36" stroke={c.mist} stroke-width="3" />
    <circle cx="13" cy="14" r="6" fill={c.gold} />
    <circle cx="35" cy="34" r="6" fill={c.red} />
    <circle cx="24" cy="24" r="4" fill={c.ivory} />
  </g>
));
export const TableArt = /* @__PURE__ */ illustration('table', () => (
  <>
    <path d="M8 23H40L37 42H32V29H16V42H11Z" fill={c.wood} />
    <path d="M3 14L11 6H37L45 14V25L37 33H11L3 25Z" fill={c.gold} />
    <path d="M7 16L13 10H35L41 16V23L35 29H13L7 23Z" fill={c.brandDeep} />
  </>
));
export const HandArt = /* @__PURE__ */ illustration('hearts', () => (
  <>
    <g transform="rotate(-18 24 24)">
      <rect x="6" y="7" width="23" height="33" rx="3" fill={c.sand} />
    </g>
    <rect x="11" y="6" width="24" height="35" rx="3" fill={c.ivory} />
    <g transform="rotate(13 24 24)">
      <rect x="18" y="7" width="25" height="35" rx="3" fill={c.paper} />
      <path
        d="M30 32C7 15 28 13 30 21C34 13 53 16 30 32Z"
        fill={c.red}
        stroke="none"
      />
    </g>
  </>
));
export const PaddleArt = /* @__PURE__ */ illustration('paddle', () => (
  <>
    <g transform="rotate(35 24 24)">
      <rect x="18" y="23" width="10" height="23" rx="3" fill={c.wood} />
      <rect x="6" y="3" width="34" height="31" rx="13" fill={c.red} />
    </g>
    <circle cx="38" cy="37" r="7" fill={c.ivory} />
  </>
));
export const MagnetArt = /* @__PURE__ */ illustration('magnet', () => (
  <>
    <g transform="rotate(35 24 24)">
      <path
        d="M6 5H17V26A7 7 0 0 0 31 26V5H42V26A18 18 0 0 1 6 26Z"
        fill={c.red}
      />
      <rect x="6" y="4" width="11" height="9" rx="1" fill={c.mist} />
      <rect x="31" y="4" width="11" height="9" rx="1" fill={c.mist} />
    </g>
  </>
));
export const DiceArt = /* @__PURE__ */ illustration('dice', () => (
  <>
    <g transform="rotate(-12 24 24)">
      <rect x="5" y="5" width="27" height="27" rx="5" fill={c.brand} />
      <circle cx="12" cy="12" r="2.7" fill={c.ivory} stroke="none" />
      <circle cx="18" cy="18" r="2.7" fill={c.ivory} stroke="none" />
      <circle cx="25" cy="25" r="2.7" fill={c.ivory} stroke="none" />
    </g>
    <g transform="rotate(10 24 24)">
      <rect x="21" y="19" width="24" height="24" rx="5" fill={c.ivory} />
      <circle cx="27" cy="25" r="2" fill={c.ink} stroke="none" />
      <circle cx="39" cy="25" r="2" fill={c.ink} stroke="none" />
      <circle cx="33" cy="31" r="2" fill={c.ink} stroke="none" />
      <circle cx="27" cy="37" r="2" fill={c.ink} stroke="none" />
      <circle cx="39" cy="37" r="2" fill={c.ink} stroke="none" />
    </g>
  </>
));
export const MoveArt = /* @__PURE__ */ illustration('move', () => (
  <>
    <circle cx="34" cy="13" r="10" fill={c.accent} />
    <circle cx="34" cy="13" r="5" fill={c.brandSoft} />
    <path
      d="M8 31V19Q8 10 18 10H19V5L28 13L19 21V16H18Q14 16 14 20V31Z"
      fill={c.ivory}
    />
    <circle cx="12" cy="34" r="10" fill={c.gold} />
    <circle cx="12" cy="34" r="5" fill={c.orange} />
  </>
));
