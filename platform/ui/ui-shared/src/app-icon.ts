import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

const jawline = 'V51Q92 70 73 70H66Q62 70 61 74L57 86Q56 89 53 89';
const silhouette = `M15 70C23 47 15 18 47 18Q64 18 70 31L80 32Q92 33 92 46${jawline}C37 90 24 84 16 76Q14 74 15 70Z`;

export const DINOSAUR: readonly {
  d: string;
  fill: string;
  detail?: boolean;
}[] = [
  {
    fill: ART.gold,
    d: 'M36 28L29 15Q25 9 32 9Q46 9 55 21ZM22 47L14 30Q10 24 17 24Q31 24 36 33ZM21 66L10 51Q5 45 13 45Q24 45 30 52Z',
  },
  { fill: ART.brand, d: silhouette, detail: true },
  {
    fill: ART.ivory,
    d: `M31 86C34 65 42 48 55 51Q75 56 92 47${jawline}Q40 90 31 86Z`,
    detail: true,
  },
  {
    fill: ART.brandDeep,
    d: 'M21 43L30 45Q34 46 33 49Q32 52 29 51L19 49ZM20 54L25 56Q29 57 28 60Q27 63 24 62L18 60Z',
    detail: true,
  },
  { fill: 'none', d: silhouette },
  {
    fill: ART.ink,
    d: 'M54.5 36a7.5 7.5 0 1 1-15 0a7.5 7.5 0 1 1 15 0ZM83.7 41a2.7 2.7 0 1 1-5.4 0a2.7 2.7 0 1 1 5.4 0Z',
    detail: true,
  },
  {
    fill: ART.paper,
    d: 'M48 30C48.7 32.5 49.5 33.3 52 34C49.5 34.7 48.7 35.5 48 38C47.3 35.5 46.5 34.7 44 34C46.5 33.3 47.3 32.5 48 30Z',
    detail: true,
  },
  {
    fill: ART.ink,
    d: 'M47 52C44 50 46 47 49 48C62 54 79 52 92 46V51C80 56 61 59 47 52Z',
    detail: true,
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
