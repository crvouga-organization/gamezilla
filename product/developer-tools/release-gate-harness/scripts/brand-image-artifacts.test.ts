import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertProperty } from '@platform/property-shared/assert-property';
import { appIcon, LAUNCH_ICON_PERCENT } from '@platform/ui-shared/app-icon';
import { ART } from '@platform/ui-shared/artwork';
import {
  COLOR_PALETTE,
  COLOR_PALETTES,
} from '@platform/ui-shared/color-palette';
import { readTurboTasks } from '@platform/workspace-cli-harness/turbo-config';
import { BRAND_ARTIFACTS } from '@product/product-brand-shared/brand-artifacts';
import {
  brandMarkSource,
  renderBrandMark,
} from '@product/product-brand-shared/brand-mark';
import { syntheticIdentity } from '@product/product-brand-shared/synthetic-identity';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import {
  BRAND_VISUALS,
  renderBrandImage,
} from '@product/ui-identity-harness/artwork';
import fc from 'fast-check';
import sharp from 'sharp';
import { BRAND_IMAGE_ARTIFACTS } from './brand-image-catalog';
import {
  createBrandImageRenderer,
  launchCanvasColorset,
  mobileImages,
} from './mobile-artwork';

const ROOT = join(import.meta.dirname, '../../../..');

test('every web install image and source icon belongs to the generated catalog', () => {
  const pwa = 'apps/client/public/pwa';
  const sitePwa = 'apps/stack/public/pwa';
  const source = 'apps/client/src';
  const actual = [
    ...readdirSync(join(ROOT, pwa))
      .filter((name) => /\.(png|svg|ico)$/.test(name))
      .map((name) => `${pwa}/${name}`),
    ...readdirSync(join(ROOT, sitePwa))
      .filter((name) => /\.(png|svg|ico)$/.test(name))
      .map((name) => `${sitePwa}/${name}`),
    ...readdirSync(join(ROOT, source))
      .filter((name) => name.includes('icon') && name.endsWith('.png'))
      .map((name) => `${source}/${name}`),
    'apps/client/public/favicon.ico',
    'apps/stack/public/favicon.ico',
    'apps/client-swift/src/assets.xcassets/app-icon.appiconset/app-icon.png',
    'apps/client-swift/src/assets.xcassets/brand-mark.imageset/mark.svg',
  ];
  const declared = [
    ...BRAND_IMAGE_ARTIFACTS.map((artifact) => artifact.path),
    ...BRAND_ARTIFACTS.filter((artifact) => artifact.path.endsWith('.svg')).map(
      (artifact) => artifact.path
    ),
  ];
  expect(actual.sort()).toEqual(declared.sort());
});

test('generated colors and transparency follow configuration across image variants', async () => {
  await assertProperty(
    'configured mark, background and transparency survive rasterization',
    fc.asyncProperty(
      fc.record({
        background: fc.tuple(
          ...Array.from({ length: 3 }, () => fc.integer({ min: 0, max: 255 }))
        ),
        transparent: fc.boolean(),
        backgroundOnly: fc.boolean(),
      }),
      async (sample) => {
        const identity = syntheticIdentity();
        const artifact = {
          path: 'icon.png',
          width: 64,
          height: 64,
          splash: false,
          ...sample,
        };
        const backgroundColor = `#${sample.background.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
        const png = await renderBrandImage(artifact, {
          ...identity,
          brand: { ...identity.brand, backgroundColor },
        });
        const pixels = await sharp(png).ensureAlpha().raw().toBuffer();
        const corner = sample.transparent
          ? [0, 0, 0, 0]
          : [...sample.background, 255];
        expect([...pixels.subarray(0, 4)]).toEqual(corner);
        const center = (32 * 64 + 32) * 4;
        expect([...pixels.subarray(center, center + 4)]).toEqual(
          sample.backgroundOnly ? corner : [0, 0, 255, 255]
        );
      }
    )
  );
});

// regression: brand-artwork-test-reads-stale-generation
test('the tests regenerate the artwork they compare under the current identity', () => {
  const tasks = readTurboTasks(ROOT);
  expect(tasks['@product/release-gate-harness#test']?.dependsOn).toContain(
    'generate:brand-artifacts'
  );
  for (const task of ['//#task:test:pbt:random', '//#task:verify:coverage'])
    expect(tasks[task]?.dependsOn).toContain(
      '@product/release-gate-harness#generate:brand-artifacts'
    );
});

test('createBrandImageRenderer deduplicates identical image specs with byte-identical output', async () => {
  const render = createBrandImageRenderer();
  const a = {
    path: 'apps/stack/public/pwa/apple-icon-180.png',
    width: 180,
    height: 180,
    splash: false,
  };
  const b = {
    path: 'apps/client/public/pwa/apple-icon-180.png',
    width: 180,
    height: 180,
    splash: false,
  };
  const first = render(a, PRODUCT);
  const second = render(b, PRODUCT);
  expect(second).toBe(first);
  const [cached, direct] = await Promise.all([
    first,
    renderBrandImage(a, PRODUCT),
  ]);
  expect(cached.equals(direct)).toBe(true);
});

describe('configured brand artwork', () => {
  for (const artifact of [...BRAND_IMAGE_ARTIFACTS, ...mobileImages()])
    test(`${artifact.path} matches the configured mark and background`, async () => {
      const actual = readFileSync(join(ROOT, artifact.path));
      expect(actual.equals(await renderBrandImage(artifact, PRODUCT))).toBe(
        true
      );
    });
});

describe('brand artwork surfaces', () => {
  test('a round icon mask keeps the entire dinosaur at tab and launcher sizes', async () => {
    for (const size of [24, 180]) {
      const alpha = await sharp(Buffer.from(appIcon('foreground')))
        .resize(size, size)
        .extractChannel('alpha')
        .raw()
        .toBuffer();
      const radius = size / 2;
      const clipped = alpha.some((opacity, index) => {
        const x = (index % size) + 0.5 - radius;
        const y = Math.floor(index / size) + 0.5 - radius;
        return opacity > 0 && Math.hypot(x, y) > radius;
      });
      expect(alpha.includes(255)).toBe(true);
      expect(clipped).toBe(false);
    }
  });

  test('browser favicons contain a transparent 16 px PNG at the declared offset', async () => {
    for (const path of ['apps/client', 'apps/stack']) {
      const ico = readFileSync(join(ROOT, path, 'public/favicon.ico'));
      expect([...ico.subarray(6, 8)]).toEqual([16, 16]);
      const png = ico.subarray(ico.readUInt32LE(18));
      expect(await sharp(png).metadata()).toMatchObject({
        width: 16,
        height: 16,
        hasAlpha: true,
      });
    }
  });

  test('header artwork carries the configured SVG and accessible product name', () => {
    const identity = syntheticIdentity();
    expect(
      decodeURIComponent(brandMarkSource(identity).split(',')[1] ?? '')
    ).toBe(renderBrandMark(identity));
    expect(renderBrandMark(identity)).toContain(
      identity.brand.markSvg.split('>').slice(1).join('>')
    );
    expect(renderBrandMark(identity)).toContain(
      `<title>${identity.brand.name}</title>`
    );
  });
});

test('the launch tile matches the launcher and crops the dinosaur at the tile edge', async () => {
  const launcher = {
    ...PRODUCT,
    brand: { ...PRODUCT.brand, ...BRAND_VISUALS },
  };
  const size = 4 * LAUNCH_ICON_PERCENT;
  const icon = await renderBrandImage(
    { path: 'icon.png', width: size, height: size, splash: false },
    launcher
  );
  const splash = await renderBrandImage(
    { path: 'launch.png', width: 400, height: 800, splash: true },
    launcher
  );
  const tile = await sharp(splash)
    .extract({
      left: 200 - size / 2,
      top: 400 - size / 2,
      width: size,
      height: size,
    })
    .raw()
    .toBuffer();
  const full = await sharp(icon).raw().toBuffer();
  expect(tile.subarray(0, 3).toString('hex')).toBe(
    COLOR_PALETTE.background.slice(1)
  );
  expect(full.subarray(0, 3)).not.toEqual(tile.subarray(0, 3));
  const row = size * 3;
  expect(
    tile
      .subarray((size / 4) * row, ((3 * size) / 4) * row)
      .equals(full.subarray((size / 4) * row, ((3 * size) / 4) * row))
  ).toBe(true);
  function colorAt(x: number, y: number) {
    const start = Math.floor(size * y) * row + Math.floor(size * x) * 3;
    return '#' + tile.subarray(start, start + 3).toString('hex');
  }
  expect(colorAt(0.5, 0.42)).toBe(ART.ink);
  expect(colorAt(0.33, 0.28)).toBe(ART.brand);
  expect(colorAt(0.18, 0.51)).toBe(ART.brand);
  expect(colorAt(0.1, 0.73)).toBe(ART.brand);
  expect(colorAt(0.76, 0.35)).toBe(ART.paper);
  expect(colorAt(0.42, 0.7)).toBe(ART.paper);
  expect(colorAt(0.35, 0.99)).toBe(ART.paper);
  expect(colorAt(0.72, 0.78)).toBe(ART.brandDeep);
  expect(colorAt(0.02, 0.98)).toBe(COLOR_PALETTE.background);
});

describe('brand artwork pixels', () => {
  test('fine details drop out of the favicon but survive on the install icon', async () => {
    const identity = syntheticIdentity();
    const mark =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="red"/><circle class="fine-detail" cx="16" cy="16" r="5" fill="blue"/></svg>';
    const brand = { ...identity.brand, markSvg: mark };
    for (const size of [16, 64]) {
      const artifact = {
        path: 'icon.png',
        width: size,
        height: size,
        splash: false,
      };
      const image = await renderBrandImage(artifact, { ...identity, brand });
      const pixel = await sharp(image)
        .extract({ left: size / 2, top: size / 2, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer();
      expect([...pixel]).toEqual(size === 16 ? [255, 0, 0] : [0, 0, 255]);
    }
  });

  test('a launch image opens on the product canvas around the configured mark', async () => {
    const identity = syntheticIdentity();
    const png = await renderBrandImage(
      { path: 'launch.png', width: 64, height: 64, splash: true },
      {
        ...identity,
        brand: { ...identity.brand, backgroundColor: '#ff0000' },
      }
    );
    const { data, info } = await sharp(png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(`#${data.subarray(0, 3).toString('hex')}`).toBe(
      COLOR_PALETTE.background
    );
    const center = (32 * info.width + 32) * info.channels;
    expect([...data.subarray(center, center + 3)]).toEqual([0, 0, 255]);
  });

  test('configuration changes the actual icon pixels, including the background', async () => {
    const identity = syntheticIdentity();
    const artifact = { path: 'icon.png', width: 64, height: 64, splash: false };
    const png = await renderBrandImage(artifact, {
      ...identity,
      brand: { ...identity.brand, backgroundColor: '#ff0000' },
    });
    const { data, info } = await sharp(png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([...data.subarray(0, 3)]).toEqual([255, 0, 0]);
    const center = (32 * info.width + 32) * info.channels;
    expect([...data.subarray(center, center + 3)]).toEqual([0, 0, 255]);
  });
});

describe('launch canvas themes', () => {
  test('a light launch image opens on the light theme canvas', async () => {
    const png = await renderBrandImage(
      {
        path: 'launch.png',
        width: 8,
        height: 8,
        splash: true,
        scheme: 'light',
      },
      PRODUCT
    );
    const { data } = await sharp(png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(`#${data.subarray(0, 3).toString('hex')}`).toBe(
      COLOR_PALETTES.light.background
    );
  });

  test('the native launch canvas defines the light canvas and a dark appearance', () => {
    const colorset = launchCanvasColorset();
    const channel = (color: string, start: number) =>
      '0x' + color.slice(start, start + 2);
    for (const scheme of ['light', 'dark'] as const) {
      const color = COLOR_PALETTES[scheme].background;
      expect(colorset).toContain(channel(color, 1));
      expect(colorset).toContain(channel(color, 3));
      expect(colorset).toContain(channel(color, 5));
    }
    expect(colorset).toContain('"value": "dark"');
  });
});
