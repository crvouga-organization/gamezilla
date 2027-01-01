import { ART as c } from '@platform/ui-shared/artwork';
import { illustration } from './frame';

function Signal() {
  return (
    <>
      <path
        d="M5 15Q24 0 43 15M11 23Q24 12 37 23M17 31Q24 25 31 31"
        stroke={c.brand}
        stroke-width="5.5"
      />
      <circle cx="24" cy="39" r="3.5" fill={c.brandStrong} stroke="none" />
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
        stroke={c.brandStrong}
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
      <path d="M13 17L29 7V39L13 31Z" fill={c.brand} />
      <rect x="26" y="6" width="6" height="34" rx="3" fill={c.accent} />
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
      fill={c.brand}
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
