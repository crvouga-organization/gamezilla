import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

export const DINOSAUR: readonly {
  d: string;
  fill: string;
  detail?: boolean;
}[] = [
  {
    fill: ART.brand,
    d: 'M45 27C30 9 37 5 57 16ZM35 42C12 24 20 15 40 27ZM29 56C7 42 15 33 34 43Z',
  },
  {
    fill: ART.paper,
    d: 'M14 54C23 61 28 54 29 41C31 22 44 15 63 15C80 15 90 23 90 36C90 48 83 53 65 53Q66 59 75 59C84 59 82 72 70 68Q72 73 71 80Q71 86 65 86H59Q52 86 52 79Q45 80 39 79Q39 86 33 86H28Q22 86 22 80V74C14 70 9 63 9 56C9 52 11 51 14 54Z',
  },
  {
    fill: ART.ink,
    d: 'M59.5 34a4.5 4.5 0 1 1-9 0a4.5 4.5 0 1 1 9 0Z',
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
