import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

export const DINOSAUR = [
  {
    fill: ART.brand,
    d: 'M13 88C-1 73 5 63 21 66C6 52 11 40 29 44C19 26 30 18 47 28L44 70Z',
  },
  {
    fill: ART.paper,
    d: 'M-9 104C11 90 16 74 21 53C26 34 42 27 58 20C74 13 88 20 89 34C90 50 74 61 56 64C51 75 58 91 65 104Z',
  },
  { fill: ART.ink, d: 'M54.8 42a4.8 4.8 0 1 1-9.6 0a4.8 4.8 0 1 1 9.6 0Z' },
] as const;

export function dinosaurFrame(shape: 'round' | 'rounded') {
  const inset = shape === 'round' ? ART_STYLE.logoWeight : 0;
  const edge = ART_STYLE.logoSize - 2 * inset;
  return {
    x: inset,
    y: inset,
    width: edge,
    height: edge,
    rx: shape === 'round' ? edge / 2 : ART_STYLE.tileRadius,
  };
}

export function appIcon(surface: IconSurface = 'rounded'): string {
  const tile =
    surface === 'foreground'
      ? ''
      : `<rect width="100%" height="100%" fill="${ART_STYLE.tile}"/>`;
  const dinosaur =
    surface === 'background'
      ? ''
      : DINOSAUR.map(({ d, fill }) => `<path d="${d}" fill="${fill}"/>`).join(
          ''
        );
  let artwork = tile + dinosaur;
  if (surface === 'rounded' || surface === 'foreground') {
    const frame = dinosaurFrame(surface === 'foreground' ? 'round' : 'rounded');
    const id = `dinosaur-${surface}`;
    const mask = `<rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" rx="${frame.rx}"/>`;
    artwork = `<defs><clipPath id="${id}">${mask}</clipPath></defs><g clip-path="url(#${id})">${artwork}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ART_STYLE.logoViewBox}">${artwork}</svg>`;
}

export const APP_ICON_SVG = appIcon();

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
