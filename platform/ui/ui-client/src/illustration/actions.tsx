import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const CheckArt = /* @__PURE__ */ illustration('check', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.brandStrong} />
    <path d="M13 24L21 32L36 16" stroke={c.paper} stroke-width="4.5" />
  </>
));
export const CrossArt = /* @__PURE__ */ illustration('cross', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.red} />
    <path d="M17 17L31 31M31 17L17 31" stroke={c.paper} stroke-width="4.5" />
  </>
));
export const InfoArt = /* @__PURE__ */ illustration('info', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.brandStrong} />
    <circle cx="24" cy="14" r="2.7" fill={c.paper} stroke="none" />
    <path d="M21 21H24V34M20 34H28" stroke={c.paper} stroke-width="3.8" />
  </>
));
export const PowerArt = /* @__PURE__ */ illustration('power', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.red} />
    <path
      d="M16 16A12 12 0 1 0 32 16M24 10V22"
      stroke={c.paper}
      stroke-width="3.8"
    />
  </>
));
export const PauseArt = /* @__PURE__ */ illustration('pause', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.accent} />
    <path d="M18 15V33M30 15V33" stroke={c.paper} stroke-width="5.5" />
  </>
));
export const UpArt = /* @__PURE__ */ illustration('up', () => (
  <path d="M24 5L43 25H32V43H16V25H5Z" fill={c.accent} />
));
export const DownArt = /* @__PURE__ */ illustration('down', () => (
  <path d="M24 43L43 23H32V5H16V23H5Z" fill={c.accent} />
));
export const ExchangeArt = /* @__PURE__ */ illustration('exchange', () => (
  <>
    <path d="M4 11H30V5L44 15L30 25V19H4Z" fill={c.orange} />
    <path d="M44 29H18V23L4 33L18 43V37H44Z" fill={c.accent} />
  </>
));
export const UndoArt = /* @__PURE__ */ illustration('undo', () => (
  <path d="M4 20L21 5V14Q45 13 43 41Q37 26 21 26V35Z" fill={c.accent} />
));
export const RefreshArt = /* @__PURE__ */ illustration('refresh', () => (
  <>
    <path
      d="M5 22A19 19 0 0 1 37 10L43 4V21H26L31 16A11 11 0 0 0 13 22Z"
      fill={c.brand}
    />
    <path
      d="M43 26A19 19 0 0 1 11 38L5 44V27H22L17 32A11 11 0 0 0 35 26Z"
      fill={c.accent}
    />
  </>
));
