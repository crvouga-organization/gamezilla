import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const CheckArt = /* @__PURE__ */ illustration('check', () => (
  <>
    <circle cx="24" cy="24" r="21" fill={c.green} />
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
    <circle cx="24" cy="24" r="21" fill={c.lagoon} />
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
    <circle cx="24" cy="24" r="21" fill={c.teal} />
    <path d="M18 15V33M30 15V33" stroke={c.paper} stroke-width="5.5" />
  </>
));
export const ExchangeArt = /* @__PURE__ */ illustration('exchange', () => (
  <>
    <path d="M4 11H30V5L44 15L30 25V19H4Z" fill={c.orange} />
    <path d="M44 29H18V23L4 33L18 43V37H44Z" fill={c.teal} />
  </>
));
export const UndoArt = /* @__PURE__ */ illustration('undo', () => (
  <path d="M4 20L21 5V14Q45 13 43 41Q37 26 21 26V35Z" fill={c.teal} />
));
export const RefreshArt = /* @__PURE__ */ illustration('refresh', () => (
  <>
    <path
      d="M5 22A19 19 0 0 1 37 10L43 4V21H26L31 16A11 11 0 0 0 13 22Z"
      fill={c.green}
    />
    <path
      d="M43 26A19 19 0 0 1 11 38L5 44V27H22L17 32A11 11 0 0 0 35 26Z"
      fill={c.teal}
    />
  </>
));

export const SendArt = /* @__PURE__ */ illustration('send', () => (
  <>
    <path d="M3 20L45 4L32 44L21 29L9 25Z" fill={c.sky} />
    <path d="M45 4L21 29L16 41L14 24Z" fill={c.blue} />
    <path d="M21 29L16 41" stroke={c.ink} stroke-width="2" />
  </>
));
export const ChainArt = /* @__PURE__ */ illustration('chain', () => (
  <>
    <g transform="rotate(44 24 24)">
      <rect x="15" y="2" width="18" height="24" rx="9" fill={c.gold} />
      <rect x="15" y="22" width="18" height="24" rx="9" fill={c.gold} />
      <rect x="21" y="7" width="6" height="13" rx="3" fill={c.paper} />
      <rect x="21" y="28" width="6" height="13" rx="3" fill={c.paper} />
      <path d="M24 17V31" stroke={c.ink} stroke-width="4" />
    </g>
  </>
));
export const RemoveArt = /* @__PURE__ */ illustration('wastebasket', () => (
  <>
    <path d="M9 14H39L36 41Q36 44 32 44H16Q12 44 12 41Z" fill={c.mist} />
    <path
      d="M18 21L19 36M24 21V36M30 21L29 36"
      stroke={c.slate}
      stroke-width="2.4"
    />
    <rect x="18" y="4" width="12" height="7" rx="3" fill={c.mist} />
    <rect x="5" y="10" width="38" height="6" rx="3" fill={c.teal} />
  </>
));
export const DownloadArt = /* @__PURE__ */ illustration('download', () => (
  <>
    <path d="M6 24H42V43H6Z" fill={c.sand} />
    <path d="M6 23H42L46 32H29L24 24L19 32H2Z" fill={c.ivory} />
    <path d="M19 3H29V13H36L24 25L12 13H19Z" fill={c.green} />
  </>
));
export const EnterArt = /* @__PURE__ */ illustration('enter', () => (
  <>
    <rect x="17" y="5" width="26" height="38" rx="3" fill={c.sand} />
    <path d="M43 5L24 10V39L43 45Z" fill={c.ochre} />
    <circle cx="29" cy="25" r="2" fill={c.ink} stroke="none" />
    <path d="M3 21H15V14L27 25L15 36V29H3Z" fill={c.green} />
  </>
));
export const LeaveArt = /* @__PURE__ */ illustration('leave', () => (
  <>
    <rect x="5" y="5" width="25" height="38" rx="3" fill={c.sand} />
    <path d="M5 5L20 10V39L5 45Z" fill={c.ochre} />
    <circle cx="15" cy="25" r="2" fill={c.ink} stroke="none" />
    <path d="M23 21H34V14L46 25L34 36V29H23Z" fill={c.green} />
  </>
));
export const ChatArt = /* @__PURE__ */ illustration('chat', () => (
  <>
    <path d="M21 38L11 45V36C-5 28 2 5 24 5C52 5 52 41 21 38Z" fill={c.sky} />
    <circle cx="14" cy="22" r="3" fill={c.ink} stroke="none" />
    <circle cx="24" cy="22" r="3" fill={c.ink} stroke="none" />
    <circle cx="34" cy="22" r="3" fill={c.ink} stroke="none" />
  </>
));
export const FlagArt = /* @__PURE__ */ illustration('flag', () => (
  <>
    <path d="M9 5V44" stroke={c.ink} stroke-width="4" />
    <path d="M10 8C23 0 27 14 42 7V28C29 34 23 21 10 29Z" fill={c.red} />
    <path d="M4 44H17" stroke={c.ink} stroke-width="3" />
  </>
));
export const PointerArt = /* @__PURE__ */ illustration('pointer', () => (
  <>
    <path d="M11 10L43 24L30 28L40 39L33 45L23 32L18 42Z" fill={c.teal} />
    <path d="M4 14H7M14 3V6M4 4L7 7" stroke={c.ochre} stroke-width="3" />
  </>
));
export const MailArt = /* @__PURE__ */ illustration('envelope', () => (
  <>
    <rect x="3" y="9" width="42" height="30" rx="5" fill={c.gold} />
    <path d="M5 37L20 23H28L43 37" fill={c.ivory} />
    <path
      d="M4 12L21 26Q24 29 27 26L44 12Q43 9 40 9H8Q5 9 4 12Z"
      fill={c.paper}
    />
  </>
));
