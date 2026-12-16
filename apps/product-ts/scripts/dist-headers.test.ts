import { expect, test } from 'bun:test';
import { distHeadersFile } from './dist-headers';

// regression: offline-reload-frozen-page-holds-local-database
test('documents stay out of the back/forward cache; hashed assets are immutable', () => {
  const headers = distHeadersFile([
    'index.html',
    '_headers',
    'favicon.ico',
    'sw.js',
    'offline-play.js',
    'assets/index-DBZfr4vT.js',
    'assets/index-CvVCyPSu.css',
    'sql-workers/sqlite-worker.js',
    'mobile-update/1.0.0.json',
    'harness/index.html',
    'harness/harness-a1.js',
  ]);
  expect(headers).toBe(
    [
      '/*',
      '\tCross-Origin-Opener-Policy: same-origin',
      '\tCross-Origin-Embedder-Policy: require-corp',
      '\tX-Content-Type-Options: nosniff',
      '\tX-Frame-Options: DENY',
      '\tReferrer-Policy: strict-origin-when-cross-origin',
      '\tStrict-Transport-Security: max-age=31536000; includeSubDomains',
      '\tPermissions-Policy: camera=(), microphone=(), geolocation=()',
      '\tCache-Control: no-store',
      '',
      '/sso-callback',
      '\tCross-Origin-Opener-Policy: same-origin-allow-popups',
      '',
      '/assets/*',
      '\t! Cache-Control',
      '\tCache-Control: public, max-age=31536000, immutable',
      '',
      '/favicon.ico',
      '\t! Cache-Control',
      '',
      '/harness/harness-a1.js',
      '\t! Cache-Control',
      '',
      '/sql-workers/*',
      '\t! Cache-Control',
      '',
    ].join('\n')
  );
});

// regression: sql-worker-files-downloaded-again-every-visit
test('a document beside the SQLite engine leaves the engine revalidatable', () => {
  const headers = distHeadersFile([
    'index.html',
    'sql-workers/sql-host.html',
    'sql-workers/sql-host.js',
    'sql-workers/sqlite-worker.js',
    'sql-workers/sqlite3.wasm',
  ]);
  const detached = headers
    .split('\n')
    .filter((_line, at, lines) => lines[at + 1] === '\t! Cache-Control');

  expect(detached).toEqual([
    '/sql-workers/sql-host.js',
    '/sql-workers/sqlite-worker.js',
    '/sql-workers/sqlite3.wasm',
  ]);
});
