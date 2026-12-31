// @io-wall-ok filesystem environment
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyReleaseWeb } from '@product/infra-server/worker-deploy';
import { PRODUCT } from '@product/product-identity-shared/product-identity';
import { assertDistBuiltFor } from './dist-commit';
import { assertPublicPages } from './public-pages';

const commit = process.env['RELEASE_COMMIT'];
const path = process.env['RELEASE_RECORD'];
if (!commit || !path) throw new Error('Missing release web evidence');
const root = join(import.meta.dirname, '..');
const source = verifyReleaseWeb(root, commit, readFileSync(path));
assertPublicPages(join(root, 'dist'), PRODUCT.brand);

assertDistBuiltFor(join(root, 'dist'), source, 'release');
