// @io-wall-ok filesystem
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  isBoolean,
  isSafeInteger,
  isString,
  objectOf,
  optional,
  parseChecked,
} from '@platform/workspace-cli-harness/checked-shape';
import type { BrandImageArtifact } from '@product/ui-identity-harness/artwork';

const directory = join(import.meta.dirname, '../brand/web-image-artifacts');

const brandImageArtifactShape = objectOf({
  path: isString,
  width: isSafeInteger,
  height: isSafeInteger,
  splash: isBoolean,
  foregroundOnly: optional(isBoolean),
  backgroundOnly: optional(isBoolean),
  transparent: optional(isBoolean),
});

function withLightSplash(
  artifact: BrandImageArtifact
): readonly BrandImageArtifact[] {
  const dark = '/apple-splash-dark-';
  if (!artifact.path.includes(dark)) return [artifact];
  return [
    artifact,
    {
      ...artifact,
      scheme: 'light',
      path: artifact.path.replace(dark, '/apple-splash-light-'),
    },
  ];
}

export const BRAND_IMAGE_ARTIFACTS: readonly BrandImageArtifact[] = readdirSync(
  directory
)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .flatMap((name) =>
    withLightSplash(
      parseChecked(
        brandImageArtifactShape,
        readFileSync(join(directory, name), 'utf8'),
        `brand image artifact ${name}`
      )
    )
  );
