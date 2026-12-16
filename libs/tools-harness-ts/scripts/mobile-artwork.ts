// @io-wall-ok filesystem
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ProductIdentity } from '@libs/product-identity-shared-ts/product-identity';
import {
  type BrandImageArtifact,
  renderBrandImage,
} from '@libs/ui-identity-harness-ts/artwork';
import { COLOR_PALETTES } from '@pkgs/ui-root-shared-ts/color-palette';

const root = join(import.meta.dirname, '../../..');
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
            color: canvasColor(COLOR_PALETTES.light.background),
          },
          {
            appearances: [{ appearance: 'luminosity', value: 'dark' }],
            idiom: 'universal',
            color: canvasColor(COLOR_PALETTES.dark.background),
          },
        ],
        info: { author: 'xcode', version: 1 },
      },
      null,
      2
    ) + '\n'
  );
}

async function write(path: string, data: string | Buffer) {
  const file = join(root, path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, data);
}

export async function generateMobileArtwork(identity: ProductIdentity) {
  for (const image of mobileImages())
    await write(image.path, await renderBrandImage(image, identity));
  const metadata = '/Splash.imageset/Contents.json';
  await write(swift + metadata, await readFile(join(root, ios + metadata)));
  for (const catalog of [ios, swift])
    await write(
      catalog + '/LaunchCanvas.colorset/Contents.json',
      launchCanvasColorset()
    );
}
