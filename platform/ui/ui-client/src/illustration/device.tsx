import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

function Phone() {
  return (
    <>
      <rect x="12" y="3" width="24" height="42" rx="5" fill={c.accent} />
      <rect x="15" y="7" width="18" height="29" rx="2" fill={c.sky} />
      <circle cx="24" cy="40" r="2" fill={c.paper} stroke="none" />
    </>
  );
}

export const DeviceArt = /* @__PURE__ */ illustration('phone', () => <Phone />);
export const HapticsArt = /* @__PURE__ */ illustration('haptics', () => (
  <>
    <Phone />
    <path
      d="M7 14Q1 24 7 34M41 14Q47 24 41 34"
      stroke={c.ochre}
      stroke-width="4"
    />
  </>
));
export const MonitorArt = /* @__PURE__ */ illustration('monitor', () => (
  <>
    <path d="M19 32H29L33 41H15Z" fill={c.mist} />
    <path d="M11 42H37" stroke={c.ink} stroke-width="3" />
    <rect x="3" y="6" width="42" height="29" rx="5" fill={c.accent} />
    <rect x="7" y="10" width="34" height="20" rx="2" fill={c.sky} />
  </>
));
export const PaymentArt = /* @__PURE__ */ illustration('payment', () => (
  <>
    <rect x="2" y="9" width="44" height="30" rx="5" fill={c.accent} />
    <path d="M3 16H45V22H3Z" fill={c.ink} stroke="none" />
    <rect
      x="8"
      y="27"
      width="10"
      height="6"
      rx="1"
      fill={c.gold}
      stroke="none"
    />
    <path d="M30 30H39" stroke={c.ivory} stroke-width="3" />
  </>
));
export const LockArt = /* @__PURE__ */ illustration('lock', () => (
  <>
    <path
      d="M12 21V16C12-1 36-1 36 16V21H30V16C30 7 18 7 18 16V21Z"
      fill={c.gold}
    />
    <rect x="6" y="18" width="36" height="26" rx="5" fill={c.accent} />
    <circle cx="24" cy="29" r="4" fill={c.gold} />
    <path d="M24 31V36" stroke={c.ink} stroke-width="3" />
  </>
));
export const KeyArt = /* @__PURE__ */ illustration('key', () => (
  <>
    <path d="M25 25L9 43H4V34L21 18A13 13 0 1 1 25 25Z" fill={c.gold} />
    <circle cx="33" cy="14" r="4.5" fill={c.ivory} />
    <path d="M11 29L17 35M16 24L22 30" stroke={c.ochre} stroke-width="3" />
  </>
));
