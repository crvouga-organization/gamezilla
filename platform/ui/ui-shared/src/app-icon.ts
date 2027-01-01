export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

function tile(radius: number): string {
  return `<defs>
    <linearGradient id="canopy" x1="25%" y1="0%" x2="70%" y2="100%">
      <stop stop-color="#159586"/>
      <stop offset="1" stop-color="#07463e"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" rx="${radius}" fill="url(#canopy)"/>`;
}

const dinosaurProfile = `<defs>
  <linearGradient id="leaf" x1=".3" y1="0" x2=".6" y2="1">
    <stop stop-color="#d5f97b"/>
    <stop offset=".33" stop-color="#a8e555"/>
    <stop offset=".8" stop-color="#73cd4c"/>
    <stop offset="1" stop-color="#49ad54"/>
  </linearGradient>
  <linearGradient id="jaw" x2="0" y2="1">
    <stop stop-color="#fff9d9"/>
    <stop offset=".65" stop-color="#ffedb4"/>
    <stop offset="1" stop-color="#ffc97b"/>
  </linearGradient>
  <linearGradient id="gold" x2="0" y2="1">
    <stop stop-color="#ffe584"/>
    <stop offset="1" stop-color="#ff992f"/>
  </linearGradient>
</defs>
<path fill="url(#gold)" d="M29 27Q27 7 34 9Q46 12 49 22L47 32ZM18 45Q2 26 12 25Q25 24 32 31L28 49ZM19 64Q1 60 7 51Q13 45 23 46L31 59Z"/>
<path fill="url(#leaf)" d="M17 54C17 32 28 19 48 19C60 19 67 25 72 35C87 35 94 43 92 56C90 70 77 77 60 77L57 88H19Q24 77 20 68Q17 62 17 54Z"/>
<path fill="url(#jaw)" d="M34 88Q34 76 44 68Q51 61 51 56Q65 68 89 60Q83 77 61 78L58 88Z"/>
<path fill="#123d36" d="M46 53Q48 51 51 54Q61 63 89 58Q81 71 66 71Q54 71 46 57Q45 55 46 53"/>
<path fill="#ff8877" d="M55 68Q61 61 74 70Q63 75 55 68"/>
<path fill="#fffdf0" d="M70 60H81L77 66Q75 68 73 66Z"/>
<ellipse fill="#123d36" cx="46" cy="42" rx="7.6" ry="9.6"/>
<circle fill="#ffffff" cx="48" cy="39" r="2.8"/>
<ellipse fill="#326631" cx="81" cy="48" rx="2.6" ry="3.2"/>
<g class="fine-detail">
  <path d="M72 38Q82 38 86 43" fill="none" stroke="#dcfb84" stroke-width="2.3" stroke-linecap="round"/>
  <path d="M19 65Q22 73 19 88H58L61 78Q73 78 80 72Q71 76 58 75L55 84H23Q24 74 19 65" fill="#16533c" opacity=".14"/>
  <path d="M32 17Q32 9 37 13M12 34Q7 26 17 28" fill="none" stroke="#fff3b0" stroke-width="2.5" stroke-linecap="round"/>
  <ellipse fill="#ffa666" cx="35" cy="56" rx="6" ry="3.5"/>
  <path d="M27 39Q33 24 49 24" fill="none" stroke="#e9ff9e" stroke-width="3.5" stroke-linecap="round"/>
  <circle fill="#419848" cx="26" cy="63" r="2.6"/>
  <circle fill="#419848" cx="31" cy="68" r="1.8"/>
</g>`;

export function appIcon(surface: IconSurface = 'rounded'): string {
  const background =
    surface === 'foreground' ? '' : tile(surface === 'rounded' ? 24 : 0);
  const foreground = surface === 'background' ? '' : dinosaurProfile;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${background}${foreground}</svg>`;
}

export const APP_ICON_SVG = appIcon();

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
