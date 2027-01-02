import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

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
