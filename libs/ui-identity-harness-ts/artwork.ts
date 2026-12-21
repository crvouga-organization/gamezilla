import type { ProductIdentity } from '@libs/product-identity-shared-ts/product-identity';
import {
  APP_ICON_SVG,
  appIcon,
  LAUNCH_ICON_PERCENT,
} from '@pkgs/ui-root-shared-ts/app-icon';
import {
  COLOR_PALETTE,
  COLOR_PALETTES,
} from '@pkgs/ui-root-shared-ts/color-palette';
import sharp from 'sharp';

export const BRAND_VISUALS = {
  markSvg: APP_ICON_SVG,
  backgroundColor: COLOR_PALETTE.background,
} as const;

export const LAUNCH_CANVAS_COLORS = {
  light: COLOR_PALETTES.light.background,
  dark: COLOR_PALETTES.dark.background,
} as const;

export type BrandImageArtifact = {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly splash: boolean;
  readonly foregroundOnly?: boolean;
  readonly androidSplash?: boolean;
  readonly backgroundOnly?: boolean;
  readonly transparent?: boolean;
  readonly scheme?: 'light' | 'dark';
};

function iconContainer(png: Buffer, size: number): Buffer {
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  header[6] = size;
  header[7] = size;
  header.writeUInt16LE(1, 10);
  header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14);
  header.writeUInt32LE(header.length, 18);
  return Buffer.concat([header, png]);
}

function iconLayer(artifact: BrandImageArtifact) {
  if (artifact.androidSplash) return { svg: APP_ICON_SVG, scale: 0.4 };
  if (artifact.splash)
    return { svg: APP_ICON_SVG, scale: LAUNCH_ICON_PERCENT / 100 };
  if (artifact.foregroundOnly)
    return { svg: appIcon('foreground'), scale: 2 / 3 };
  if (artifact.backgroundOnly) return { svg: appIcon('background'), scale: 1 };
  return {
    svg: artifact.transparent ? APP_ICON_SVG : appIcon('launcher'),
    scale: 1,
  };
}

function canvasBackground(
  artifact: BrandImageArtifact,
  identity: ProductIdentity
) {
  if (artifact.transparent) return { r: 0, g: 0, b: 0, alpha: 0 };
  if (artifact.scheme === 'light') return COLOR_PALETTES.light.background;
  return artifact.splash
    ? COLOR_PALETTE.background
    : identity.brand.backgroundColor;
}

type RawMark = {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 2 | 3 | 4;
};

const MAX_MARK_CACHE_ENTRIES = 256;
const markCache = new Map<string, Promise<RawMark>>();

function rasterizeMark(svg: string, markSize: number): Promise<RawMark> {
  const key = `${String(markSize)}:${svg}`;
  const cached = markCache.get(key);
  if (cached !== undefined) return cached;
  if (markCache.size >= MAX_MARK_CACHE_ENTRIES) markCache.clear();
  const pending = sharp(Buffer.from(svg), {
    svg: {
      stylesheet: markSize <= 16 ? '.fine-detail { display: none }' : undefined,
    },
  })
    .resize(markSize, markSize)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .then(({ data, info }) => ({
      data,
      width: info.width,
      height: info.height,
      channels: info.channels,
    }));
  markCache.set(key, pending);
  return pending;
}

export async function renderBrandImage(
  artifact: BrandImageArtifact,
  identity: ProductIdentity
): Promise<Buffer> {
  const side = Math.min(artifact.width, artifact.height);
  const shared = identity.brand.markSvg === APP_ICON_SVG;
  const { svg, scale } = shared
    ? iconLayer(artifact)
    : {
        svg: identity.brand.markSvg,
        scale: artifact.path.endsWith('.ico')
          ? 1
          : artifact.splash
            ? LAUNCH_ICON_PERCENT / 100
            : 0.8,
      };
  const markSize = Math.max(1, Math.round(side * scale));
  const mark =
    artifact.backgroundOnly && !shared
      ? null
      : await rasterizeMark(svg, markSize);
  const composite = sharp({
    create: {
      width: artifact.width,
      height: artifact.height,
      channels: 4,
      background: canvasBackground(artifact, identity),
    },
  }).composite(
    mark === null
      ? []
      : [
          {
            input: mark.data,
            raw: {
              width: mark.width,
              height: mark.height,
              channels: mark.channels,
            },
            gravity: 'centre',
          },
        ]
  );
  const png = await (artifact.transparent ? composite : composite.removeAlpha())
    .png({ compressionLevel: 6, adaptiveFiltering: false })
    .toBuffer();
  return artifact.path.endsWith('.ico')
    ? iconContainer(png, artifact.width)
    : png;
}

export function createBrandImageRenderer(): (
  artifact: BrandImageArtifact,
  identity: ProductIdentity
) => Promise<Buffer> {
  const rendered = new Map<string, Promise<Buffer>>();
  return (artifact, identity) => {
    const key = JSON.stringify([
      artifact.width,
      artifact.height,
      artifact.splash,
      Boolean(artifact.foregroundOnly),
      Boolean(artifact.backgroundOnly),
      Boolean(artifact.transparent),
      Boolean(artifact.androidSplash),
      artifact.scheme ?? 'dark',
      artifact.path.endsWith('.ico'),
      identity.brand.backgroundColor,
      identity.brand.markSvg,
    ]);
    let pending = rendered.get(key);
    if (pending === undefined) {
      pending = renderBrandImage(artifact, identity);
      rendered.set(key, pending);
    }
    return pending;
  };
}
export const videoPalette = {
  board: '#090a1c',
  ink: '#111227',
  marker: '#15142a',
  court: '#202943',
  darkSquare: '#222845',
  tile: '#242741',
  lightSquare: '#303757',
  track: '#353551',
  divider: '#424d74',
  wall: '#515878',
  blue: '#54eaff',
  green: '#83f68b',
  purple: '#a886ff',
  muted: '#b6b8da',
  red: '#c72d55',
  hint: '#eeeefa',
  pink: '#ff5983',
  headline: '#ff719b',
  orange: '#ff944c',
  gold: '#ffda54',
  white: '#ffffff',
  font: 'DejaVu Sans',
};
