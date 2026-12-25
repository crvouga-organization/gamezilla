// @io-wall-ok filesystem environment
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { findWorkspaceRoot } from '@pkgs/fs-server-ts/workspaces';
import { generateMobileArtwork } from './mobile-artwork';

const client = resolve(
  findWorkspaceRoot(import.meta.dirname),
  'apps/product-client-ts'
);
const bundle = resolve(client, 'dist-mobile');
for (const path of ['pwa', 'sw.js', 'unregister.html', '.vite']) {
  await removeTree(resolve(bundle, path));
}
const html = await readFile(resolve(bundle, 'index.html'), 'utf8');
if (!html.includes('Content-Security-Policy'))
  throw new Error('Expected mobile document policy');
for (const path of [
  'sql-workers/sqlite-worker.js',
  'sql-workers/sqlite3.wasm',
]) {
  if (!(await readFile(resolve(bundle, path))).length)
    throw new Error('Empty ' + path);
}

await generateMobileArtwork(PRODUCT);

const pkg: unknown = JSON.parse(
  await readFile(resolve(client, 'package.json'), 'utf8')
);
if (
  typeof pkg !== 'object' ||
  pkg === null ||
  !('version' in pkg) ||
  typeof pkg.version !== 'string'
) {
  throw new Error('Invalid product-client package.json version');
}
const build = process.env['MOBILE_BUILD_NUMBER'] ?? '1';
if (!/^[1-9]\d*$/.test(build) || Number(build) > 2100000000)
  throw new Error('Invalid mobile build number');
const admob =
  process.env['ADMOB_IOS_APP_ID'] || 'ca-app-pub-3940256099942544~1458002511';
if (!/^ca-app-pub-\d{16}~\d{10}$/.test(admob))
  throw new Error('Invalid AdMob app ID');
const settings = {
  MOBILE_DISPLAY_NAME: PRODUCT.brand.name,
  MOBILE_API_HOST: 'api.' + PRODUCT.brand.domain,
  MOBILE_AUTH_SCHEME: PRODUCT.external.deepLinkScheme,
  MOBILE_WEB_HOST: 'www.' + PRODUCT.brand.domain,
  PRODUCT_BUNDLE_IDENTIFIER: PRODUCT.external.appleBundleId,
  MARKETING_VERSION: pkg.version,
  CURRENT_PROJECT_VERSION: build,
};
for (const value of Object.values(settings)) {
  if (!/^[\p{L}\p{N} ._-]+$/u.test(value))
    throw new Error('Invalid xcconfig value');
}
await writeFile(
  resolve(client, 'ios/App/Mobile.xcconfig'),
  Object.entries({ ...settings, ADMOB_IOS_APP_ID: admob })
    .map(([key, value]) => key + ' = ' + value + '\n')
    .join('')
);
