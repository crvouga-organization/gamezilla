export const LAUNCH_ICON_PERCENT = 28;

type IconSurface =
  | 'rounded'
  | 'launcher'
  | 'background'
  | 'rounded-background'
  | 'foreground';

function tile(rounded: boolean): string {
  return `<defs>
    <radialGradient id="canopy" cx=".52" cy=".28" r=".82">
      <stop stop-color="#338d7d"/>
      <stop offset="1" stop-color="#073832"/>
    </radialGradient>
  </defs>
  <rect width="100" height="100" rx="${rounded ? 24 : 0}" fill="url(#canopy)"/>`;
}

const dinosaurProfile = `<defs>
  <linearGradient id="jade" x1=".5" y1="0" x2=".3" y2="1">
    <stop stop-color="#bdde80"/>
    <stop offset=".36" stop-color="#71a63e"/>
    <stop offset="1" stop-color="#214e29"/>
  </linearGradient>
  <linearGradient id="brass" x1="0" x2=".3" y2="1">
    <stop stop-color="#fff1a6"/>
    <stop offset=".5" stop-color="#ffc85d"/>
    <stop offset="1" stop-color="#ab6012"/>
  </linearGradient>
  <linearGradient id="base">
    <stop stop-color="#b97421"/>
    <stop offset=".26" stop-color="#ffe282"/>
    <stop offset=".42" stop-color="#ce8e31"/>
    <stop offset=".72" stop-color="#ffd36e"/>
    <stop offset="1" stop-color="#994c0b"/>
  </linearGradient>
</defs>
<path fill="url(#brass)" d="M28 28 21 17Q18 14 25 11Q36 6 46 9ZM23 49 12 38Q9 33 28 26ZM25 70 12 60Q9 57 23 47Z"/>
<path fill="url(#jade)" d="M19 82C28 64 19 52 23 36C27 16 40 5 54 7C63 8 67 14 76 15Q89 16 89 27Q89 36 79 35C59 34 46 38 47 48C48 60 66 63 68 82Q46 87 19 82Z"/>
<path fill="#ffebad" d="M58 84C57 66 34 63 34 46Q34 37 42 29L60 36C52 38 46 42 47 49C49 61 65 65 66 83Z"/>
<path fill="url(#jade)" d="M41 21Q50 8 62 12L76 15Q89 16 89 27Q89 36 79 35L57 36Q37 36 41 21"/>
<path fill="#193b20" d="M55 27Q69 29 89 28L88.6 30Q64 30 55 27"/>
<circle cx="57" cy="19" r="3.7" fill="#142616"/>
<ellipse cx="83" cy="22" rx="1.8" ry="1.15" fill="#315420"/>
<path fill="url(#base)" d="M18 81Q43 85 69 81L71 85Q73 86 73 91Q44 96 14 91Q14 86 16 85Z"/>
<g class="fine-detail">
  <circle cx="56" cy="18" r="1" fill="#fff9dc"/>
  <path d="M33 23Q45 5 62 13M17 85Q44 89 70 85" stroke="#fff6bf" stroke-width="1.7" fill="none" stroke-linecap="round"/>
  <path d="M25 56Q27 43 32 35Q30 54 47 64Q27 58 25 56" fill="#b7da76" opacity=".28"/>
</g>`;

/**
 * Standalone vector for the wordmark and favicon. The launch renderer uses
 * the same silhouette as a painted piece above this tile at larger sizes.
 */
export function appIcon(surface: IconSurface = 'rounded'): string {
  const background =
    surface === 'foreground'
      ? ''
      : tile(surface === 'rounded' || surface === 'rounded-background');
  const foreground =
    surface === 'background' || surface === 'rounded-background'
      ? ''
      : dinosaurProfile;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${background}${foreground}</svg>`;
}

export const APP_ICON_SVG = appIcon();

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
