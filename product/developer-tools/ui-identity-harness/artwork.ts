import { fileURLToPath } from 'node:url';
import {
  APP_ICON_SVG,
  appIcon,
  LAUNCH_ICON_PERCENT,
} from '@platform/ui-shared/app-icon';
import {
  COLOR_PALETTE,
  COLOR_PALETTES,
} from '@platform/ui-shared/color-palette';
import type { ProductIdentity } from '@product/product-identity-shared/product-identity';
import sharp from 'sharp';

export const BRAND_VISUALS = {
  markSvg: APP_ICON_SVG,
  backgroundColor: COLOR_PALETTE.background,
} as const;

export const MASCOT_ART_PATH =
  'platform/ui/ui-client/assets/illustrations/mascot.webp';

const painting = fileURLToPath(new URL('./dinosaur.webp', import.meta.url));

export function renderMascotArt(): Promise<Buffer> {
  return sharp(painting).resize(96, 96).webp({ quality: 94 }).toBuffer();
}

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

type IconLayer = 'rounded' | 'launcher' | 'foreground' | 'background';

function iconLayer(artifact: BrandImageArtifact): {
  layer: IconLayer;
  scale: number;
} {
  if (artifact.androidSplash) return { layer: 'rounded', scale: 0.4 };
  if (artifact.splash)
    return { layer: 'rounded', scale: LAUNCH_ICON_PERCENT / 100 };
  if (artifact.foregroundOnly) return { layer: 'foreground', scale: 2 / 3 };
  if (artifact.backgroundOnly) return { layer: 'background', scale: 1 };
  return { layer: artifact.transparent ? 'rounded' : 'launcher', scale: 1 };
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

type RasterizedMark = {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
  readonly channels: 1 | 2 | 3 | 4;
};

const MAX_CACHED_MARKS = 256;
const RASTERIZED_MARK_CACHE = new Map<string, Promise<RasterizedMark>>();

async function renderLayer(
  svg: string,
  markSize: number,
  layer: IconLayer | undefined
): Promise<RasterizedMark> {
  const image = sharp(Buffer.from(svg), {
    svg: {
      stylesheet: markSize <= 16 ? '.fine-detail { display: none }' : undefined,
    },
  }).resize(markSize, markSize);
  const painted =
    layer !== undefined && layer !== 'background' && markSize >= 48;
  let mark = image;
  if (painted) {
    mark = sharp(painting).resize(markSize, markSize);
    if (layer !== 'foreground') {
      const background = appIcon(
        layer === 'rounded' ? 'rounded-background' : 'background'
      );
      mark = sharp(Buffer.from(background))
        .resize(markSize, markSize)
        .composite([{ input: await mark.png().toBuffer() }]);
    }
  }
  return mark
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .then(({ data, info }) => ({
      data,
      width: info.width,
      height: info.height,
      channels: info.channels,
    }));
}

function rasterizeMark(
  svg: string,
  markSize: number,
  layer: IconLayer | undefined
): Promise<RasterizedMark> {
  const key = `${String(markSize)}\0${layer ?? svg}`;
  const cached = RASTERIZED_MARK_CACHE.get(key);
  if (cached !== undefined) return cached;
  const rendered = renderLayer(svg, markSize, layer);
  if (RASTERIZED_MARK_CACHE.size < MAX_CACHED_MARKS) {
    RASTERIZED_MARK_CACHE.set(key, rendered);
  }
  return rendered;
}

export async function renderBrandImage(
  artifact: BrandImageArtifact,
  identity: ProductIdentity
): Promise<Buffer> {
  const side = Math.min(artifact.width, artifact.height);
  const shared = identity.brand.markSvg === APP_ICON_SVG;
  const { layer, scale } = shared
    ? iconLayer(artifact)
    : {
        layer: undefined,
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
      : await rasterizeMark(
          layer ? appIcon(layer) : identity.brand.markSvg,
          markSize,
          layer
        );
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
