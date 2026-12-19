// @io-wall-ok process filesystem

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { checkResponse } from './local-play-response';

const paths = [
  '/',
  '/play',
  '/local-chess',
  '/privacy',
  '/terms',
  '/delete-account',
  '/local-chess.js',
  '/chess-license.txt',
  '/pwa/favicon-196.png',
  '/pwa/manifest-icon-512.maskable.png',
];
const missing = [
  '/unavailable',
  '/more/account',
  '/api',
  '/api/health',
  '/sw.js',
];

function asset(path: string): string {
  if (missing.includes(path)) return '404.html';
  if (path === '/') return 'index.html';
  return path.slice(1) + (path.includes('.') ? '' : '.html');
}

export async function checkLocalPlay(directory: string, origin: string) {
  const required = readFileSync(join(directory, '_headers'), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('  '))
    .map((line) => {
      const at = line.indexOf(':');
      return {
        name: line.slice(0, at).trim(),
        value: line.slice(at + 1).trim(),
      };
    });
  if (
    !required.some(
      (h) =>
        h.name === 'Content-Security-Policy' &&
        h.value.includes("connect-src 'none'")
    )
  )
    throw new Error('Missing local-only policy');
  for (const path of [...paths, ...missing]) {
    const expected = readFileSync(join(directory, asset(path)));
    for (const method of ['GET', 'HEAD']) {
      for (const accept of ['text/html', '*/*']) {
        await checkResponse({
          status: missing.includes(path) ? 404 : 200,
          origin,
          path,
          method,
          accept,
          required,
          expected,
        });
      }
    }
  }
}

if (import.meta.main) {
  const directory = process.argv[2];
  if (!directory) throw new Error('Supply the generated local play directory');
  await checkLocalPlay(directory, 'https://play.' + PRODUCT.brand.domain);
  process.stdout.write('Public local play checks passed\n');
}
