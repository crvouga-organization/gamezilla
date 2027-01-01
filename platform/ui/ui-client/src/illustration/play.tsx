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
export const CheckerboardArt = /* @__PURE__ */ illustration(
  'checkerboard',
  () => (
    <>
      <g transform="rotate(-7 24 24)">
        <rect x="5" y="5" width="38" height="38" rx="3" fill={c.sand} />
        <rect x="9" y="9" width="30" height="30" rx="1" fill={c.ivory} />
        <path
          d="M9 9h10v10H9ZM29 9h10v10H29ZM19 19h10v10H19ZM9 29h10v10H9ZM29 29h10v10H29Z"
          fill={c.pine}
          stroke="none"
        />
      </g>
    </>
  )
);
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
export const PawnsArt = /* @__PURE__ */ illustration('pawns', () => (
  <>
    <g transform="translate(3 2)">
      <path d="M3 31L7 14H15L19 31Z" fill={c.teal} />
      <rect x="1" y="29" width="20" height="5" rx="2" fill={c.teal} />
      <circle cx="11" cy="9" r="8" fill={c.teal} />
      <rect x="4" y="15" width="14" height="4" rx="2" fill={c.teal} />
    </g>
    <g transform="translate(23 10)">
      <path d="M3 31L7 14H15L19 31Z" fill={c.red} />
      <rect x="1" y="29" width="20" height="5" rx="2" fill={c.red} />
      <circle cx="11" cy="9" r="8" fill={c.red} />
      <rect x="4" y="15" width="14" height="4" rx="2" fill={c.red} />
    </g>
  </>
));
