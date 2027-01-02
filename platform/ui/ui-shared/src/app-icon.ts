import { ART, ART_STYLE } from './artwork.ts';

export const LAUNCH_ICON_PERCENT = 28;

type IconSurface = 'rounded' | 'launcher' | 'background' | 'foreground';

export const DINOSAUR = [
  {
    fill: ART.brand,
    d: 'M27.5 31a6.5 6.5 0 1 1 13 0a6.5 6.5 0 1 1 -13 0ZM14.5 46a7.5 7.5 0 1 1 15 0a7.5 7.5 0 1 1 -15 0ZM8.5 64a8.5 8.5 0 1 1 17 0a8.5 8.5 0 1 1 -17 0ZM4.5 84a9.5 9.5 0 1 1 19 0a9.5 9.5 0 1 1 -19 0Z',
  },
  {
    fill: ART.paper,
    d: 'M10 110C19 92 19 74 23 56C28 35 43 25 60 26C78 27 89 37 88 49C87 62 73 68 56 67C54 82 59 97 66 110Z',
  },
  { fill: ART.ink, d: 'M58.2 43a3.8 3.8 0 1 1 7.6 0a3.8 3.8 0 1 1 -7.6 0Z' },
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

// Launch icon variants share the DINOSAUR shapes and differ only in
// fills, so a native build can pre-bundle them and the app can switch
// between them at runtime (iOS alternate icons, Android activity
// aliases) without another store build. New shapes still need a native
// build; choosing among these does not.
export type LaunchIconVariant = 'violet' | 'ink' | 'paper';

export const LAUNCH_ICON_VARIANTS: readonly LaunchIconVariant[] = [
  'violet',
  'ink',
  'paper',
];

// [tile, body, belly, eye]
const VARIANT_FILLS: Record<
  LaunchIconVariant,
  readonly [string, string, string, string]
> = {
  violet: [ART_STYLE.tile, ART.brand, ART.paper, ART.ink],
  ink: [ART.ink, ART.paper, ART.brand, ART.ink],
  paper: [ART.paper, ART.brand, ART.ink, ART.paper],
};

export function appIcon(
  surface: IconSurface = 'rounded',
  variant: LaunchIconVariant = 'violet'
): string {
  const fills = VARIANT_FILLS[variant];
  const tile =
    surface === 'foreground'
      ? ''
      : `<rect width="100%" height="100%" fill="${fills[0]}"/>`;
  const dinosaur =
    surface === 'background'
      ? ''
      : DINOSAUR.map(
          ({ d }, index) => `<path d="${d}" fill="${fills[index + 1]}"/>`
        ).join('');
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
