import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

const silhouette =
  'M8 49C19 58 32 55 36 42L38 29C40 16 48 10 61 10H68Q78 10 81 20L87 22Q94 24 94 32V39Q94 48 84 48H68L70 57C72 70 63 80 49 80C26 80 10 68 6 51Q5 47 8 49Z';

export const DINOSAUR: readonly {
  d: string;
  fill: string;
  detail?: boolean;
}[] = [
  {
    fill: ART.gold,
    d: 'M41 29L32 19Q30 16 34 15L50 13L55 17ZM35 46L22 38Q19 36 22 34L37 28L42 32ZM25 59L14 47Q12 44 16 44L31 45L34 49Z',
  },
  {
    fill: ART.lagoon,
    d: 'M49 71L61 65L69 74Q79 73 79 80V85Q79 88 76 88H64Q61 88 59 85Z',
  },
  {
    fill: ART.green,
    d: silhouette,
    detail: true,
  },
  {
    fill: ART.ivory,
    d: 'M19 66Q49 77 54 53Q55 43 66 43L94 39Q94 48 84 48H68L70 57C72 70 63 80 49 80Q31 80 19 66Z',
    detail: true,
  },
  {
    fill: ART.pine,
    d: 'M37 38L44 40Q48 42 45 45Q43 47 35 44ZM33 48L39 51Q42 54 39 56Q37 58 29 51Z',
    detail: true,
  },
  { fill: 'none', d: silhouette },
  {
    fill: ART.ink,
    d: 'M63 28a4.4 4.4 0 1 1-8.8 0a4.4 4.4 0 1 1 8.8 0M86 31a1.8 1.8 0 1 1-3.6 0a1.8 1.8 0 1 1 3.6 0',
    detail: true,
  },
  {
    fill: 'none',
    d: 'M65 38Q73 44 94 38',
  },
  {
    fill: ART.green,
    d: 'M56 54Q61 51 66 55L73 55Q78 55 77 60Q76 64 71 64L65 63Q58 64 56 60',
  },
  {
    fill: ART.green,
    d: 'M34 62Q45 55 52 64Q57 71 49 78L47 81Q54 81 54 87V89Q54 91 51 91H34Q30 91 31 86L33 76',
  },
] as const;

export function appIcon(surface: IconSurface = 'rounded'): string {
  const tile =
    surface === 'foreground'
      ? ''
      : `<rect width="100%" height="100%" rx="${surface === 'rounded' ? ART_STYLE.tileRadius : 0}" fill="${ART_STYLE.tile}"/>`;
  const dinosaur =
    surface === 'background'
      ? ''
      : DINOSAUR.map(
          (layer) =>
            `<path d="${layer.d}" fill="${layer.fill}" stroke="${layer.detail ? 'none' : ART_STYLE.stroke}"/>`
        ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ART_STYLE.logoViewBox}" stroke-linejoin="round" stroke-width="${ART_STYLE.logoWeight}">${tile}${dinosaur}</svg>`;
}

export const APP_ICON_SVG = appIcon();

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
