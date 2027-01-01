import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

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
