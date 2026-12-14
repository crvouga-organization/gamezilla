import { BRAND_ARTIFACTS } from '@libs/product-brand-shared-ts/brand-artifacts';
import { renderBrandMark } from '@libs/product-brand-shared-ts/brand-mark';
import type { ProductIdentity } from '@libs/product-identity-shared-ts/product-identity';
import {
  APP_ICON_SVG,
  appIcon,
  LAUNCH_ICON_PERCENT,
} from '@pkgs/ui-root-shared-ts/app-icon';
import { COLOR_PALETTE } from '@pkgs/ui-root-shared-ts/color-palette';
import sharp from 'sharp';

export type BrandImageArtifact = {
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly splash: boolean;
  readonly foregroundOnly?: boolean;
  readonly androidSplash?: boolean;
  readonly backgroundOnly?: boolean;
  readonly transparent?: boolean;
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
  return artifact.splash
    ? COLOR_PALETTE.background
    : identity.brand.backgroundColor;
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
        svg: renderBrandMark(identity),
        scale: artifact.path.endsWith('.ico')
          ? 1
          : artifact.splash
            ? LAUNCH_ICON_PERCENT / 100
            : 0.8,
      };
  const markSize = Math.max(1, Math.round(side * scale));
  const mark = await sharp(Buffer.from(svg), {
    svg: {
      stylesheet: markSize <= 16 ? '.fine-detail { display: none }' : undefined,
    },
  })
    .resize(markSize, markSize)
    .png()
    .toBuffer();
  const composite = sharp({
    create: {
      width: artifact.width,
      height: artifact.height,
      channels: 4,
      background: canvasBackground(artifact, identity),
    },
  }).composite(
    artifact.backgroundOnly && !shared
      ? []
      : [{ input: mark, gravity: 'centre' }]
  );
  const png = await (artifact.transparent ? composite : composite.removeAlpha())
    .png({ compressionLevel: 6, adaptiveFiltering: false })
    .toBuffer();
  return artifact.path.endsWith('.ico')
    ? iconContainer(png, artifact.width)
    : png;
}

export function identityDocuments(identity: ProductIdentity) {
  return BRAND_ARTIFACTS.map((artifact) => ({
    path: artifact.path,
    text: artifact.render(identity, COLOR_PALETTE.background),
  }));
}
