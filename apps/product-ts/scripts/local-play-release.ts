// @io-wall-ok filesystem process
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { assertDistBuiltFor } from './dist-commit';
import { assertPublicPages } from './public-pages';

const files = [
  'play.html',
  'local-chess.html',
  'local-chess.js',
  'chess-license.txt',
  'privacy.html',
  'terms.html',
  'delete-account.html',
  'pwa/favicon-196.png',
  'pwa/manifest-icon-512.maskable.png',
];

const headers = `/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  X-Content-Type-Options: nosniff
  Cache-Control: no-store
`;

export function localDocument(html: string, domain: string): string {
  const page = html
    .replaceAll('https://www.' + domain + '/', 'https://play.' + domain + '/')
    .replace(
      /<a href="\/more\/account">Open Account<\/a> in your browser/g,
      'Open Account in the main app'
    )
    .replace(/<a href="\/more\/account">Open Account<\/a>/g, '');
  if (
    /data-online-choice|\/more\/account|<form\b|<iframe\b|<script\b(?! type="module" src="\/local-chess\.js"><\/script>)/i.test(
      page
    )
  )
    throw new Error('Unexpected online content in local release');
  return page;
}

export function buildLocalPlay(
  dist: string,
  parent: string,
  commit: string
): string {
  if (!/^[a-f0-9]{40}$/.test(commit))
    throw new Error('Expected a full release commit');
  assertDistBuiltFor(dist, commit);
  assertPublicPages(dist, PRODUCT.brand);
  const assets = files.map((file) => {
    const data = readFileSync(join(dist, file));
    if (!data.length) throw new Error('Missing content for ' + file);
    return {
      file,
      data: file.endsWith('.html')
        ? localDocument(data.toString(), PRODUCT.brand.domain)
        : data,
    };
  });
  mkdirSync(parent, { recursive: true });
  const output = mkdtempSync(join(parent, 'local-play-'));
  mkdirSync(join(output, 'pwa'));
  for (const { file, data } of assets) {
    writeFileSync(join(output, file), data);
    if (file === 'play.html') writeFileSync(join(output, 'index.html'), data);
  }
  writeFileSync(join(output, '_headers'), headers);
  writeFileSync(
    join(output, '404.html'),
    readFileSync(
      join(
        import.meta.dirname,
        '../../../pkgs/ui-shell-client-ts/src/local-play-404.html'
      )
    )
  );
  return output;
}

if (import.meta.main)
  process.stdout.write(
    buildLocalPlay('dist', '.cache', process.argv[2] ?? '') + '\n'
  );
