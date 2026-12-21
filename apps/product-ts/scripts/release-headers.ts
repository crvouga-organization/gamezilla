// @io-wall-ok filesystem
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { mobileAssociations } from '@libs/product-identity-shared-ts/mobile-identity';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { artifactDigest } from '@pkgs/vite-workspace-resolver-server-ts/artifact-protection';
import { distHeadersFile } from './dist-headers';

export function writeDistHeaders(
  dist: string,
  apiOrigin: string,
  credentials: {
    applePrefix?: string | undefined;
    playCertificates?: string | undefined;
  }
) {
  const generated = [];
  const associations = mobileAssociations(
    PRODUCT,
    credentials.applePrefix,
    credentials.playCertificates
  );
  const directory = join(dist, '.well-known');
  mkdirSync(directory, { recursive: true });
  for (const [name, document] of Object.entries(associations)) {
    const content = JSON.stringify(document);
    writeFileSync(join(directory, name), content, { flag: 'wx' });
    generated.push({
      path: '.well-known/' + name,
      sha256: artifactDigest(content),
    });
  }
  const files = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(dist.length + 1)
        .replaceAll('\\', '/')
    );
  const indexPath = join(dist, 'index.html');
  const unregisterPath = join(dist, 'unregister.html');
  const indexHtml = existsSync(indexPath)
    ? readFileSync(indexPath, 'utf8')
    : undefined;
  const unregisterHtml = existsSync(unregisterPath)
    ? readFileSync(unregisterPath, 'utf8')
    : undefined;
  const headers = distHeadersFile(files, {
    indexHtml,
    unregisterHtml,
    apiOrigin,
  });
  writeFileSync(join(dist, '_headers'), headers, { flag: 'wx' });
  generated.push({ path: '_headers', sha256: artifactDigest(headers) });
  return generated;
}
