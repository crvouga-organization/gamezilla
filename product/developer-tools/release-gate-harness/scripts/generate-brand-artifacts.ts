#!/usr/bin/env bun
// @io-wall-ok process

import { join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { writeGenerated } from '@platform/workspace-cli-harness/write-generated';
import { BRAND_ARTIFACTS } from '@product/product-brand-shared/brand-artifacts';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import {
  BRAND_VISUALS,
  MASCOT_ART_PATH,
  renderMascotArt,
} from '@product/ui-identity-harness/artwork';
import { BRAND_IMAGE_ARTIFACTS } from './brand-image-catalog';
import {
  createBrandImageRenderer,
  generateMobileArtwork,
} from './mobile-artwork';

const ROOT = findWorkspaceRoot(import.meta.dirname);

function line(text: string): void {
  process.stdout.write(`${text}\n`);
}

for (const artifact of BRAND_ARTIFACTS) {
  const path = join(ROOT, artifact.path);
  writeGenerated(path, artifact.render(PRODUCT, BRAND_VISUALS.backgroundColor));
  line(`checked ${artifact.path}`);
}

writeGenerated(join(ROOT, MASCOT_ART_PATH), await renderMascotArt());
line(`checked ${MASCOT_ART_PATH}`);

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
  writeGenerated(path, buffer);
  line(`checked ${artifact.path}`);
}
