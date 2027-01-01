import { PaddleArt } from '@platform/ui-client/illustration';
import { illustration } from '@platform/ui-client/illustration-frame';
import { ART as c } from '@platform/ui-shared/artwork';
import type { GameTileMotif } from './index';

const KnightArt = /* @__PURE__ */ illustration('chess', () => (
  <>
    <path
      d="M12 40C13 32 25 29 24 19L13 26Q10 28 7 24L5 21L17 9L15 3L25 7L30 4Q43 13 37 28Q34 35 39 40Z"
      fill={c.ivory}
    />
    <path
      d="M29 6Q42 13 37 27Q34 33 38 39H28Q25 33 30 26Q36 17 29 6Z"
      fill={c.sand}
    />
    <circle cx="20" cy="13" r="2" fill={c.ink} stroke="none" />
    <rect x="9" y="39" width="33" height="6" rx="2" fill={c.ochre} />
  </>
));
const DiscsArt = /* @__PURE__ */ illustration('connect-four', () => (
  <>
    <rect x="4" y="5" width="40" height="35" rx="4" fill={c.blue} />
    <rect x="2" y="38" width="44" height="6" rx="2" fill={c.sky} />
    <g stroke-width="1.6">
      <circle cx="10.5" cy="12" r="3.75" fill={c.ink} />
      <circle cx="19.5" cy="12" r="3.75" fill={c.ink} />
      <circle cx="28.5" cy="12" r="3.75" fill={c.red} />
      <circle cx="37.5" cy="12" r="3.75" fill={c.ink} />
      <circle cx="10.5" cy="22" r="3.75" fill={c.ink} />
      <circle cx="19.5" cy="22" r="3.75" fill={c.red} />
      <circle cx="28.5" cy="22" r="3.75" fill={c.gold} />
      <circle cx="37.5" cy="22" r="3.75" fill={c.ink} />
      <circle cx="10.5" cy="32" r="3.75" fill={c.red} />
      <circle cx="19.5" cy="32" r="3.75" fill={c.gold} />
      <circle cx="28.5" cy="32" r="3.75" fill={c.red} />
      <circle cx="37.5" cy="32" r="3.75" fill={c.gold} />
    </g>
  </>
));
const FleetArt = /* @__PURE__ */ illustration('battleship', () => (
  <>
    <path d="M22 19V4M17 8H27" stroke={c.ink} stroke-width="3" />
    <rect x="16" y="13" width="14" height="10" rx="1" fill={c.mist} />
    <path d="M9 23L4 18M36 23L43 17" stroke={c.ink} stroke-width="3" />
    <path d="M3 22H45L36 37H11Z" fill={c.slate} />
    <path d="M7 26H40L38 29H9Z" fill={c.mist} stroke="none" />
    <path
      d="M3 35Q10 29 17 35T31 35T45 35V41Q38 35 31 41T17 41T3 41Z"
      fill={c.sky}
    />
  </>
));
const CardsArt = /* @__PURE__ */ illustration('hearts', () => (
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
const LettersArt = /* @__PURE__ */ illustration('word-tiles', () => (
  <>
    <rect x="14" y="3" width="20" height="20" rx="3" fill={c.sand} />
    <path d="M19 18L24 8L29 18M21 15H27" stroke={c.ink} stroke-width="2.5" />
    <rect x="3" y="24" width="20" height="20" rx="3" fill={c.sand} />
    <path
      d="M10 29V39H14C19 39 19 34 14 34H10M14 34C18 34 18 29 14 29H10"
      stroke={c.ink}
      stroke-width="2.5"
    />
    <rect x="25" y="24" width="20" height="20" rx="3" fill={c.sand} />
    <path d="M39 30C28 23 28 45 39 38" stroke={c.ink} stroke-width="2.5" />
  </>
));
const WallsArt = /* @__PURE__ */ illustration('quoridor', () => (
  <>
    <path d="M4 19L24 8L44 19V31L24 43L4 31Z" fill={c.ochre} />
    <path d="M4 19L24 8L44 19L24 31Z" fill={c.ivory} />
    <path d="M14 14L35 25M34 14L13 25" stroke={c.wood} stroke-width="1.5" />
    <path d="M6 19V9L23 2V12Z" fill={c.wood} />
    <path d="M24 28V18L39 10V20Z" fill={c.wood} />
    <path d="M17 31L22 18L28 18L32 31Z" fill={c.red} />
    <circle cx="24" cy="17" r="6" fill={c.red} />
  </>
));
const CratesArt = /* @__PURE__ */ illustration('sokoban', () => (
  <>
    <rect x="5" y="5" width="38" height="38" rx="3" fill={c.wood} />
    <rect x="9" y="9" width="30" height="30" rx="1" fill={c.sand} />
    <path d="M6 36L36 6L42 12L12 42Z" fill={c.ochre} />
    <rect x="3" y="3" width="9" height="9" rx="2" fill={c.slate} />
    <rect x="3" y="36" width="9" height="9" rx="2" fill={c.slate} />
    <rect x="36" y="3" width="9" height="9" rx="2" fill={c.slate} />
    <rect x="36" y="36" width="9" height="9" rx="2" fill={c.slate} />
  </>
));
const PathsArt = /* @__PURE__ */ illustration('numberlink', () => (
  <>
    <rect x="3" y="3" width="42" height="42" rx="6" fill={c.slate} />
    <path d="M11 31V15Q11 11 15 11H30" stroke={c.gold} stroke-width="4" />
    <path d="M36 18V32Q36 36 32 36H20" stroke={c.teal} stroke-width="4" />
    <path d="M20 26L26 20" stroke={c.red} stroke-width="4" />
    <circle
      cx="11"
      cy="31"
      r="4"
      fill={c.gold}
      stroke={c.ink}
      stroke-width="1.5"
    />
    <circle
      cx="30"
      cy="11"
      r="4"
      fill={c.gold}
      stroke={c.ink}
      stroke-width="1.5"
    />
    <circle
      cx="36"
      cy="18"
      r="4"
      fill={c.teal}
      stroke={c.ink}
      stroke-width="1.5"
    />
    <circle
      cx="20"
      cy="36"
      r="4"
      fill={c.teal}
      stroke={c.ink}
      stroke-width="1.5"
    />
    <circle
      cx="20"
      cy="26"
      r="4"
      fill={c.red}
      stroke={c.ink}
      stroke-width="1.5"
    />
    <circle
      cx="26"
      cy="20"
      r="4"
      fill={c.red}
      stroke={c.ink}
      stroke-width="1.5"
    />
  </>
));
const TrailsArt = /* @__PURE__ */ illustration('light-cycles', () => (
  <>
    <path d="M3 14H13M4 20H9" stroke={c.teal} stroke-width="3" />
    <circle cx="12" cy="31" r="9" fill={c.ink} />
    <circle cx="36" cy="31" r="9" fill={c.ink} />
    <circle cx="12" cy="31" r="5" stroke={c.sky} stroke-width="3" />
    <circle cx="36" cy="31" r="5" stroke={c.sky} stroke-width="3" />
    <path
      d="M9 22L16 16L24 19L32 9L41 20C28 18 26 27 25 33H20Q20 21 9 22Z"
      fill={c.teal}
    />
    <path d="M19 17L24 9L31 11L25 19Z" fill={c.gold} />
  </>
));

export const emblems = {
  cards: CardsArt,
  checkered: KnightArt,
  court: PaddleArt,
  crates: CratesArt,
  discs: DiscsArt,
  fleet: FleetArt,
  letters: LettersArt,
  paths: PathsArt,
  trails: TrailsArt,
  walls: WallsArt,
} satisfies Record<GameTileMotif, typeof PaddleArt>;
