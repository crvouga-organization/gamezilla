import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

export const SettingsArt = /* @__PURE__ */ illustration('gear', () => (
  <>
    <path
      d="M19 3H29L30 9L34 11L39 9L45 18L40 22V26L45 30L39 39L33 37L30 39L29 45H19L18 39L14 37L9 39L3 30L8 26V22L3 18L9 9L14 11L18 9Z"
      fill={c.teal}
    />
    <circle cx="24" cy="24" r="10" fill={c.gold} />
    <circle cx="24" cy="24" r="5" fill={c.ink} />
  </>
));
export const SlidersArt = /* @__PURE__ */ illustration('sliders', () => (
  <>
    <path d="M5 11H43M5 24H43M5 37H43" stroke={c.lagoon} stroke-width="5" />
    <circle cx="32" cy="11" r="5.5" fill={c.gold} />
    <circle cx="15" cy="24" r="5.5" fill={c.orange} />
    <circle cx="28" cy="37" r="5.5" fill={c.gold} />
  </>
));
export const MixerArt = /* @__PURE__ */ illustration('mixer', () => (
  <>
    <rect x="3" y="4" width="42" height="40" rx="6" fill={c.teal} />
    <path d="M13 12V36M24 12V36M35 12V36" stroke={c.ink} stroke-width="2.5" />
    <rect x="8" y="15" width="10" height="6" rx="2" fill={c.gold} />
    <rect x="19" y="27" width="10" height="6" rx="2" fill={c.gold} />
    <rect x="30" y="20" width="10" height="6" rx="2" fill={c.gold} />
  </>
));
export const MoonArt = /* @__PURE__ */ illustration('moon', () => (
  <path d="M29 4A20 20 0 1 0 44 30A16 16 0 0 1 29 4Z" fill={c.gold} />
));
export const SunArt = /* @__PURE__ */ illustration('sun', () => (
  <>
    <g transform="rotate(0 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(45 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(90 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(135 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(180 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(225 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(270 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <g transform="rotate(315 24 24)">
      <path d="M24 3V7" stroke={c.ochre} stroke-width="4" />
    </g>
    <circle cx="24" cy="24" r="12" fill={c.gold} />
  </>
));
export const ThemeArt = /* @__PURE__ */ illustration('palette', () => (
  <>
    <path
      d="M24 4C-5 4-2 45 23 44Q33 44 30 36Q26 28 36 28C54 28 43 4 24 4Z"
      fill={c.sand}
    />
    <circle cx="14" cy="15" r="4" fill={c.red} stroke="none" />
    <circle cx="25" cy="11" r="4" fill={c.gold} stroke="none" />
    <circle cx="35" cy="17" r="4" fill={c.green} stroke="none" />
    <circle cx="10" cy="25" r="4" fill={c.blue} stroke="none" />
    <circle cx="17" cy="34" r="4" fill={c.lagoon} stroke="none" />
  </>
));

function Phone() {
  return (
    <>
      <rect x="12" y="3" width="24" height="42" rx="5" fill={c.teal} />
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
    <rect x="3" y="6" width="42" height="29" rx="5" fill={c.teal} />
    <rect x="7" y="10" width="34" height="20" rx="2" fill={c.sky} />
  </>
));
export const PaymentArt = /* @__PURE__ */ illustration('payment', () => (
  <>
    <rect x="2" y="9" width="44" height="30" rx="5" fill={c.teal} />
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
    <rect x="6" y="18" width="36" height="26" rx="5" fill={c.teal} />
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

function Signal() {
  return (
    <>
      <path
        d="M5 15Q24 0 43 15M11 23Q24 12 37 23M17 31Q24 25 31 31"
        stroke={c.green}
        stroke-width="5.5"
      />
      <circle cx="24" cy="39" r="3.5" fill={c.lagoon} stroke="none" />
    </>
  );
}

export const WifiArt = /* @__PURE__ */ illustration('wifi', () => <Signal />);
function OffSlash() {
  return (
    <>
      <path d="M6 6L42 42" stroke={c.paper} stroke-width="7" />
      <path d="M6 6L42 42" stroke={c.red} stroke-width="4.5" />
    </>
  );
}

export const OfflineArt = /* @__PURE__ */ illustration('offline', () => (
  <>
    <Signal />
    <OffSlash />
  </>
));
function Microphone() {
  return (
    <>
      <rect x="15" y="3" width="18" height="28" rx="9" fill={c.gold} />
      <path
        d="M16 12H21M16 18H21M27 12H32M27 18H32"
        stroke={c.ochre}
        stroke-width="2.5"
      />
      <path
        d="M9 21C9 42 39 42 39 21M24 37V44M17 44H31"
        stroke={c.lagoon}
        stroke-width="3.5"
      />
    </>
  );
}

export const MicrophoneArt = /* @__PURE__ */ illustration('microphone', () => (
  <Microphone />
));
export const MicOffArt = /* @__PURE__ */ illustration('mic-off', () => (
  <>
    <Microphone />
    <OffSlash />
  </>
));
function Speaker() {
  return (
    <>
      <path d="M14 29L19 42H12L7 29Z" fill={c.ochre} />
      <rect x="3" y="17" width="16" height="14" rx="4" fill={c.gold} />
      <path d="M13 17L29 7V39L13 31Z" fill={c.green} />
      <rect x="26" y="6" width="6" height="34" rx="3" fill={c.teal} />
    </>
  );
}

export const SoundArt = /* @__PURE__ */ illustration('sound', () => (
  <>
    <Speaker />
    <path
      d="M36 17Q41 24 36 30M40 12Q49 23 40 35"
      stroke={c.ochre}
      stroke-width="3"
    />
  </>
));
export const MutedArt = /* @__PURE__ */ illustration('muted', () => (
  <>
    <Speaker />
    <path d="M35 19L44 29M44 19L35 29" stroke={c.red} stroke-width="4" />
  </>
));
export const HeadphonesArt = /* @__PURE__ */ illustration('headphones', () => (
  <>
    <path
      d="M4 31V23C4-4 44-4 44 23V31H38V23C38 5 10 5 10 23V31Z"
      fill={c.green}
    />
    <rect x="3" y="22" width="13" height="20" rx="5" fill={c.gold} />
    <rect x="32" y="22" width="13" height="20" rx="5" fill={c.gold} />
  </>
));
export const MusicArt = /* @__PURE__ */ illustration('music', () => (
  <>
    <path d="M13 34V10L41 4V32H36V14L18 18V35Z" fill={c.gold} />
    <circle cx="11" cy="37" r="7" fill={c.ochre} />
    <circle cx="34" cy="32" r="7" fill={c.ochre} />
  </>
));
