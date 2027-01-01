import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

const profile =
  'M22 81C32 60 19 50 27 29C33 12 46 4 60 9C67 11 69 16 80 17C94 18 94 35 82 35H66C50 35 44 44 55 54C65 63 73 70 73 81Z';

export const DINOSAUR: readonly {
  d: string;
  fill: string;
  detail?: boolean;
}[] = [
  {
    fill: ART.gold,
    d: 'M31 28Q25 23 20 15Q19 12 25 10Q36 5 48 7L53 11ZM25 46Q16 41 12 36Q9 33 14 30Q21 25 32 23ZM27 66Q19 64 12 58Q9 55 14 51Q19 46 27 43Z',
  },
  {
    fill: ART.green,
    d: profile,
    detail: true,
  },
  {
    fill: ART.ivory,
    d: 'M60 34C52 34 43 40 43 48C43 60 63 62 64 81H72C72 70 63 63 54 55C43 45 50 36 66 36Z',
    detail: true,
  },
  {
    fill: ART.pine,
    d: 'M25.8 48C29 62 54 60 57 81H23.5C28 70 27 65 25.8 48Z',
    detail: true,
  },
  { fill: 'none', d: profile },
  {
    fill: ART.ink,
    d: 'M62 20a3 3 0 1 1-6 0a3 3 0 1 1 6 0M77 28h9a.95.95 0 0 1 0 1.9h-9a.95.95 0 0 1 0-1.9',
    detail: true,
  },
  { fill: ART.gold, d: 'M21 79H73Q76 79 76 82V86H18V82Q18 79 21 79Z' },
  {
    fill: ART.ochre,
    d: 'M17 85H77Q80 85 80 88V91Q80 94 77 94H17Q14 94 14 91V88Q14 85 17 85Z',
  },
] as const;

export function appIcon(surface: IconSurface = 'rounded'): string {
  const tile =
    surface === 'foreground'
      ? ''
      : `<rect width="100%" height="100%" rx="${surface === 'rounded' ? ART_STYLE.tileRadius : 0}" fill="${ART_STYLE.tile}"/>`;
  const piece =
    surface === 'background'
      ? ''
      : DINOSAUR.map(
          (layer) =>
            `<path d="${layer.d}" fill="${layer.fill}" stroke="${layer.detail ? 'none' : ART_STYLE.stroke}"/>`
        ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ART_STYLE.logoViewBox}" stroke-linejoin="round" stroke-width="${ART_STYLE.logoWeight}">${tile}${piece}</svg>`;
}

export const APP_ICON_SVG = appIcon();

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
