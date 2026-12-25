import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FIXTURE_PATH = resolve(
  import.meta.dirname,
  '../../../brand/product-identity-shared-neutral/fixtures/verification-identity.json'
);

function readBrandName(): string {
  const parsed: unknown = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  if (typeof parsed === 'object' && parsed !== null && 'brand' in parsed) {
    const { brand } = parsed;
    if (typeof brand === 'object' && brand !== null && 'name' in brand) {
      if (typeof brand.name === 'string') return brand.name;
    }
  }
  throw new Error(`${FIXTURE_PATH} has no brand.name`);
}

export const fixtureBrandName: string = readBrandName();
