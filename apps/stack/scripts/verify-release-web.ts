// @io-wall-ok filesystem process environment
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { verifyReleaseWeb } from '@product/infra-server/worker-deploy';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { assertDistBuiltFor } from './dist-commit';
import { assertPublicPages } from './public-pages';

const commit = process.env['RELEASE_COMMIT'];
const path = process.env['RELEASE_RECORD'];
if (!commit || !path) throw new Error('Missing release web evidence');
const root = join(import.meta.dirname, '..');
verifyReleaseWeb(root, commit, readFileSync(path));
assertPublicPages(join(root, 'dist'), PRODUCT.brand);

const dist = join(root, 'dist');
const files = assertDistBuiltFor(dist, commit, 'release');
const archives = files.filter((file) =>
  /^assets\/mobile-[a-f0-9]{64}\.zip$/.test(file.path)
);
const archive = archives[0];
if (
  !archive ||
  archives.length !== 1 ||
  archive.path !== `assets/mobile-${archive.sha256}.zip`
)
  throw new Error('Missing or inconsistent mobile update archive');
const stage = mkdtempSync(join(tmpdir(), 'verify-mobile-'));
try {
  await new Bun.Archive(readFileSync(join(dist, archive.path))).extract(stage);
  assertDistBuiltFor(stage, commit);
} finally {
  removeTree(stage);
}
