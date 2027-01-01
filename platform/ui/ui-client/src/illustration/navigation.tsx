import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const AutomationArt = /* @__PURE__ */ illustration('robot', () => (
  <>
    <path d="M24 17V11" stroke-width="3" />
    <path d="M24 13C15 14 10 10 10 3Q24 2 24 13Z" fill={c.brand} />
    <path d="M24 13Q24 2 37 3Q37 14 24 13Z" fill={c.brandSoft} />
    <rect x="2" y="23" width="44" height="14" rx="5" fill={c.orange} />
    <rect x="6" y="15" width="36" height="29" rx="12" fill={c.ivory} />
    <rect x="10" y="21" width="28" height="19" rx="8" fill={c.ink} />
    <g data-robot-expression="" stroke={c.brandSoft}>
      <path d="M17 28v4m14-4v4" stroke-width="3.7" />
      <path d="M21 34q3 3 6 0" />
    </g>
  </>
));
export const NotificationsArt = /* @__PURE__ */ illustration('bell', () => (
  <>
    <circle cx="24" cy="8" r="4" fill={c.ochre} />
    <circle cx="24" cy="38" r="6" fill={c.orange} />
    <path
      fill={c.gold}
      d="M9 24C9 2 39 2 39 24Q39 29 43 33Q46 38 40 38H8Q2 38 5 33Q9 29 9 24Z"
    />
    <path stroke={c.ochre} stroke-width="3" d="M12 32H36" />
  </>
));
export const SearchArt = /* @__PURE__ */ illustration('magnifier', () => (
  <>
    <path fill={c.ochre} d="M27 32L33 26 44 37Q48 41 42 45Q40 46 37 43Z" />
    <circle cx="20" cy="20" r="17" fill={c.gold} />
    <circle cx="20" cy="20" r="12" fill={c.sky} />
    <path d="M13 20Q13 13 20 13" stroke={c.paper} stroke-width="3" />
  </>
));
export const ProfileArt = /* @__PURE__ */ illustration('profile-card', () => (
  <>
    <rect x="2" y="7" width="44" height="34" rx="6" fill={c.ivory} />
    <path
      d="M28 17h12m-12 7h12m-12 7h7"
      stroke={c.brandStrong}
      stroke-width="3"
    />
    <g fill={c.brandDeep} stroke="none">
      <circle cx="15" cy="19" r="5.5" />
      <path d="M6 34Q6 25 15 25T24 34Z" />
    </g>
  </>
));

export const HomeArt = /* @__PURE__ */ illustration('home', () => (
  <>
    <rect x="9" y="19" width="30" height="25" rx="3" fill={c.orange} />
    <rect x="20" y="28" width="8" height="16" rx="1" fill={c.ivory} />
    <path d="M2 22L24 3L46 22L41 28L24 13L7 28Z" fill={c.blue} />
  </>
));
