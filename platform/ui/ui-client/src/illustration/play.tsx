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
    <path d="M2 12L10 7L18 16L8 30L2 26Z" fill={c.green} />
    <path d="M46 12L38 7L30 16L40 29L46 25Z" fill={c.teal} />
  </>
));
export const MatchmakingArt = /* @__PURE__ */ illustration('swords', () => (
  <>
    <g transform="translate(48 0) scale(-1 1)">
      <path d="M7 4L15 6L37 30L31 36L6 13L4 4Z" fill={c.mist} />
      <path d="M7 7L34 33L31 35L8 13Z" fill={c.slate} stroke="none" />
      <path d="M33 32L43 42" stroke={c.ink} stroke-width="7" />
      <path d="M34 33L43 42" stroke={c.green} stroke-width="4" />
      <path d="M25 38L38 25" stroke={c.ink} stroke-width="7" />
      <path d="M25 38L38 25" stroke={c.gold} stroke-width="4" />
    </g>
    <g transform="translate(0)">
      <path d="M7 4L15 6L37 30L31 36L6 13L4 4Z" fill={c.mist} />
      <path d="M7 7L34 33L31 35L8 13Z" fill={c.slate} stroke="none" />
      <path d="M33 32L43 42" stroke={c.ink} stroke-width="7" />
      <path d="M34 33L43 42" stroke={c.teal} stroke-width="4" />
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
        fill={c.green}
      />
    </g>
  </>
));
export const BoardArt = /* @__PURE__ */ illustration('game-board', () => (
  <g transform="rotate(-7 24 24)">
    <rect x="5" y="5" width="38" height="38" rx="5" fill={c.pine} />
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
    <path d="M7 16L13 10H35L41 16V23L35 29H13L7 23Z" fill={c.pine} />
  </>
));
export const HandArt = /* @__PURE__ */ illustration('hand', () => (
  <>
    <g transform="rotate(-20 24 24)">
      <rect x="7" y="10" width="21" height="32" rx="3" fill={c.ivory} />
      <path d="M11 15L15 20L11 25L8 20Z" fill={c.red} stroke="none" />
    </g>
    <rect x="14" y="5" width="21" height="32" rx="3" fill={c.paper} />
    <path d="M20 10L24 15L20 20L16 15Z" fill={c.red} stroke="none" />
    <g transform="rotate(14 24 24)">
      <rect x="21" y="10" width="21" height="32" rx="3" fill={c.ivory} />
      <path
        d="M31 16Q19 28 30 27L28 32H35L33 27Q43 28 31 16Z"
        fill={c.ink}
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
      <rect x="5" y="5" width="27" height="27" rx="5" fill={c.green} />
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
    <circle cx="34" cy="13" r="10" fill={c.teal} />
    <circle cx="34" cy="13" r="5" fill={c.mint} />
    <path
      d="M8 31V19Q8 10 18 10H19V5L28 13L19 21V16H18Q14 16 14 20V31Z"
      fill={c.ivory}
    />
    <circle cx="12" cy="34" r="10" fill={c.gold} />
    <circle cx="12" cy="34" r="5" fill={c.orange} />
  </>
));

export const VictoryArt = /* @__PURE__ */ illustration('trophy', () => (
  <>
    <path
      d="M13 10H3Q3 26 17 26H31Q45 26 45 10H35V15H40Q39 21 32 21H16Q9 21 8 15H13Z"
      fill={c.ochre}
    />
    <rect x="20" y="26" width="8" height="14" rx="2" fill={c.ochre} />
    <path d="M11 6H37V16Q37 30 24 32Q11 30 11 16Z" fill={c.gold} />
    <rect x="11" y="38" width="26" height="6" rx="2" fill={c.green} />
    <path
      d="M24 10L27 15L33 16L28 20L29 26L24 23L19 26L20 20L15 16L21 15Z"
      fill={c.ochre}
      stroke="none"
    />
  </>
));
export const TournamentsArt = /* @__PURE__ */ illustration('medal', () => (
  <>
    <path d="M5 4H17L30 23H18Z" fill={c.blue} />
    <path d="M43 4H31L18 23H30Z" fill={c.sky} />
    <circle cx="24" cy="30" r="15" fill={c.gold} />
    <path
      d="M24 20L27 26L34 27L29 32L30 39L24 35L18 39L19 32L14 27L21 26Z"
      fill={c.ochre}
      stroke="none"
    />
  </>
));
export const StarArt = /* @__PURE__ */ illustration('star', () => (
  <>
    <path
      d="M24 3L31 16L45 18L35 29L37 44L24 37L11 44L13 29L3 18L17 16Z"
      fill={c.gold}
    />
    <path
      d="M24 11L28 20L38 21L30 28L31 37L24 33Z"
      fill={c.ochre}
      stroke="none"
    />
  </>
));
export const CrownArt = /* @__PURE__ */ illustration('crown', () => (
  <>
    <path d="M6 36L3 13L16 22L24 6L32 22L45 13L42 36Z" fill={c.gold} />
    <rect x="6" y="35" width="36" height="7" rx="3" fill={c.ochre} />
    <circle cx="24" cy="25" r="4" fill={c.teal} />
    <circle cx="4" cy="12" r="3" fill={c.red} stroke="none" />
    <circle cx="44" cy="12" r="3" fill={c.red} stroke="none" />
    <circle cx="24" cy="6" r="3" fill={c.red} stroke="none" />
  </>
));
export const RewardsArt = /* @__PURE__ */ illustration('gift', () => (
  <>
    <path
      d="M24 15Q3 15 10 6Q16 0 24 15Q32 0 38 6Q45 15 24 15Z"
      fill={c.gold}
    />
    <rect x="6" y="18" width="36" height="26" rx="3" fill={c.green} />
    <rect x="3" y="14" width="42" height="9" rx="2" fill={c.mint} />
    <rect x="20" y="14" width="8" height="30" rx="1" fill={c.gold} />
  </>
));
export const FireArt = /* @__PURE__ */ illustration('fire', () => (
  <>
    <path
      d="M24 45C8 45 2 31 12 17L15 25Q24 15 20 3Q34 10 33 23L38 16C48 35 36 45 24 45Z"
      fill={c.orange}
    />
    <path
      d="M24 43Q12 41 20 30L22 33L27 21Q38 39 24 43Z"
      fill={c.gold}
      stroke="none"
    />
  </>
));
