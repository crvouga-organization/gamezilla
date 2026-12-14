// Keep the tile and controller in the same coordinate space on every platform.
const outline =
  'M31 21H69C80 21 86 27 89 40L96 70C99 83 85 89 77 79L68 67Q65 63 60 63H40Q35 63 32 67L23 79C15 89 1 83 4 70L11 40C14 27 20 21 31 21Z';
const controls =
  'M26.5 31.3h5q1.7 0 1.7 1.7v5.8H39q1.7 0 1.7 1.7v5q0 1.7-1.7 1.7h-5.8V53q0 1.7-1.7 1.7h-5q-1.7 0-1.7-1.7v-5.8H19q-1.7 0-1.7-1.7v-5q0-1.7 1.7-1.7h5.8V33q0-1.7 1.7-1.7ZM59.7 48.75a5.55 5.55 0 1 0 11.1 0 5.55 5.55 0 1 0-11.1 0ZM71.2 37.25a5.55 5.55 0 1 0 11.1 0 5.55 5.55 0 1 0-11.1 0Z';

// Fraction of the shorter viewport edge occupied by the launch tile.
export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

export function appIcon(surface: IconSurface = 'rounded'): string {
  const radius = surface === 'rounded' ? 24 : 0;
  const tile =
    surface === 'foreground'
      ? ''
      : `
    <defs>
      <linearGradient id="app-violet" x1="22%" y1="-10%" x2="78%" y2="110%">
        <stop stop-color="#9772ff"/>
        <stop offset="1" stop-color="#5426d9"/>
      </linearGradient>
    </defs>
    <rect width="100" height="100" rx="${radius}" fill="url(#app-violet)"/>`;
  const controller =
    surface === 'background'
      ? ''
      : `
    <path transform="translate(9 9) scale(.82)" fill="white" fill-rule="evenodd" d="${outline}${controls}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${tile}${controller}</svg>`;
}

export const APP_ICON_SVG = appIcon();
