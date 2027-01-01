import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

// The ivory fill and the outline share the inner curve and crossbar of the G.
const jawline =
  'C30 35 28 76 54 76Q68 76 71 67H56Q50 67 50 61.5Q50 56 56 56H86Q92 56 91 62Q85 89 54 89';
const silhouette = `M17 52C17 30 32 14 53 14Q69 14 76 27L82 28Q92 30 92 38Q92 41 87 42Q73 45 56 41${jawline}C33 89 17 74 17 52Z`;

export const DINOSAUR: readonly {
  d: string;
  fill: string;
  detail?: boolean;
}[] = [
  {
    fill: ART.gold,
    d: 'M39 27L27 15Q22 10 30 10Q44 9 51 18ZM23 49L13 33Q9 27 16 27Q28 26 34 32ZM24 70L10 56Q6 52 13 51Q22 49 29 54Z',
  },
  { fill: ART.ivory, d: 'M64 41L79 42L74 49Q72 52 69 49Z' },
  { fill: ART.brand, d: silhouette, detail: true },
  {
    fill: ART.ivory,
    d: `M34 84C21 61 34 36 56 41${jawline}Q42 89 34 84Z`,
    detail: true,
  },
  {
    fill: ART.brandDeep,
    d: 'M18 38L29 42Q33 43 32 46Q31 49 27 48L17 44ZM17 49L25 52Q29 53 28 56Q27 59 23 58L17 56Z',
    detail: true,
  },
  { fill: 'none', d: silhouette },
  {
    fill: ART.ink,
    d: 'M56.75 30a6.75 6.75 0 1 1-13.5 0a6.75 6.75 0 1 1 13.5 0ZM84.5 35.5a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0Z',
    detail: true,
  },
  {
    fill: ART.paper,
    d: 'M51 25Q52 28 55 29Q52 30 51 33Q50 30 47 29Q50 28 51 25Z',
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
