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
      '/sql-workers/*',
      '\t! Cache-Control',
      '',
    ].join('\n')
  );
});
