#!/usr/bin/env bun
// @io-wall-ok filesystem process
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BRAND_ARTIFACTS } from '@libs/product-brand-shared-ts/brand-artifacts';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { BRAND_VISUALS } from '@libs/ui-identity-harness-ts/artwork';
import { BRAND_IMAGE_ARTIFACTS } from './brand-image-catalog';
import {
  createBrandImageRenderer,
  generateMobileArtwork,
} from './mobile-artwork';

const ROOT = join(import.meta.dirname, '../../..');

function line(text: string): void {
  process.stdout.write(`${text}\n`);
}

for (const artifact of BRAND_ARTIFACTS) {
  const path = join(ROOT, artifact.path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, artifact.render(PRODUCT, BRAND_VISUALS.backgroundColor));
  line(`wrote ${artifact.path}`);
}

const render = createBrandImageRenderer();
const [renderedImages] = await Promise.all([
  Promise.all(
    BRAND_IMAGE_ARTIFACTS.map(async (artifact) => ({
      artifact,
      buffer: await render(artifact, PRODUCT),
    }))
  ),
  generateMobileArtwork(PRODUCT, render),
]);
for (const { artifact, buffer } of renderedImages) {
  const path = join(ROOT, artifact.path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buffer);
  line(`wrote ${artifact.path}`);
}
