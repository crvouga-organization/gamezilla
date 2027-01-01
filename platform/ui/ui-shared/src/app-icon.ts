import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

const plates = 'C6 57 11 47 21 48C11 40 19 31 28 34C21 23 32 18 41 24';
const silhouette = `M15 70Q16 67 17 63${plates}C49 19 55 19 63 16C75 11 85 17 86 29C87 42 76 52 62 56C53 58 54 73 60 85Q62 89 57 89C41 91 26 85 16 76Q13 74 15 70Z`;

export const DINOSAUR: readonly {
  d: string;
  fill: string;
  detail?: boolean;
}[] = [
  { fill: ART.paper, d: silhouette, detail: true },
  {
    fill: ART.brandSoft,
    d: `M17 63${plates}C24 33 25 49 17 63Z`,
    detail: true,
  },
  { fill: 'none', d: silhouette },
  {
    fill: ART.brandSoft,
    d: 'M45.5 44a5.5 3 0 1 1-11 0a5.5 3 0 1 1 11 0Z',
    detail: true,
  },
  {
    fill: ART.ink,
    d: 'M51 36a4 4 0 1 1-8 0a4 4 0 1 1 8 0ZM61 42C59 40 61 38 63 39Q69 42 75 37C77 35 79 38 77 40Q69 46 61 42Z',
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
