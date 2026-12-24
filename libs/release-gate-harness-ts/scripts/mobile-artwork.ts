// @io-wall-ok filesystem
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ProductIdentity } from '@libs/product-identity-shared-ts/product-identity';
import { writeGenerated } from '@libs/tools-harness-ts/write-generated';
import {
  type BrandImageArtifact,
  LAUNCH_CANVAS_COLORS,
  renderBrandImage,
} from '@libs/ui-identity-harness-ts/artwork';
import { findWorkspaceRoot } from '@pkgs/fs-server-ts/workspaces';

const root = findWorkspaceRoot(import.meta.dirname);
const client = 'apps/product-client-ts';
const ios = client + '/ios/App/App/Assets.xcassets';
const swift = 'apps/product-client-swift/src/assets.xcassets';

export function mobileImages(): BrandImageArtifact[] {
  const images: BrandImageArtifact[] = [];
  function add(
    path: string,
    size: number,
    options: Partial<BrandImageArtifact> = {}
  ) {
    images.push({ path, width: size, height: size, splash: false, ...options });
  }
  add(ios + '/AppIcon.appiconset/AppIcon-512@2x.png', 1024);
  for (const catalog of [ios, swift])
    add(catalog + '/Splash.imageset/splash.png', 1024, {
      splash: true,
      transparent: true,
    });
  for (const [density, size] of Object.entries({
    mdpi: 48,
    hdpi: 72,
    xhdpi: 96,
    xxhdpi: 144,
    xxxhdpi: 192,
  })) {
    const dir = client + '/android/app/src/main/res/mipmap-' + density;
    add(dir + '/ic_launcher.png', size);
    add(dir + '/ic_launcher_round.png', size);
    const adaptive = size * 2.25;
    add(dir + '/ic_launcher_background.png', adaptive, {
      backgroundOnly: true,
    });
    add(dir + '/ic_launcher_foreground.png', adaptive, {
      foregroundOnly: true,
      transparent: true,
    });
    add(dir + '/launch_splash.png', size * 6, {
      androidSplash: true,
      transparent: true,
    });
  }
  return images;
}

function canvasColor(color: string) {
  const channel = (start: number) => '0x' + color.slice(start, start + 2);
  return {
    'color-space': 'srgb',
    components: {
      red: channel(1),
      green: channel(3),
      blue: channel(5),
      alpha: '1.000',
    },
  };
}

export function launchCanvasColorset(): string {
  return (
    JSON.stringify(
      {
        colors: [
          {
            idiom: 'universal',
            color: canvasColor(LAUNCH_CANVAS_COLORS.light),
          },
          {
            appearances: [{ appearance: 'luminosity', value: 'dark' }],
            idiom: 'universal',
            color: canvasColor(LAUNCH_CANVAS_COLORS.dark),
          },
        ],
        info: { author: 'xcode', version: 1 },
      },
      null,
      2
    ) + '\n'
  );
}

function write(path: string, data: string | Buffer) {
  const file = join(root, path);
  writeGenerated(file, data);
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

export async function generateMobileArtwork(
  identity: ProductIdentity,
  render: (
    artifact: BrandImageArtifact,
    product: ProductIdentity
  ) => Promise<Buffer> = renderBrandImage
) {
  const metadata = '/Splash.imageset/Contents.json';
  const colorset = launchCanvasColorset();
  await Promise.all([
    ...mobileImages().map(async (image) => {
      write(image.path, await render(image, identity));
    }),
    readFile(join(root, ios + metadata)).then((data) =>
      write(swift + metadata, data)
    ),
    ...[ios, swift].map((catalog) =>
      write(catalog + '/LaunchCanvas.colorset/Contents.json', colorset)
    ),
  ]);
}
