import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  brandHost,
  brandOrigin,
} from '@product/product-identity-shared/brand-hosts';
import {
  contentSecurityPolicy,
  distHeadersFile,
  inlineScriptHashes,
} from './dist-headers';

const EXPECTED_DIST_FILES = [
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
] as const;

function expectedDistHeaders(expectedCsp: string): string {
  return [
    '/*',
    '\tCross-Origin-Opener-Policy: same-origin',
    '\tCross-Origin-Embedder-Policy: require-corp',
    `\tContent-Security-Policy: ${expectedCsp}`,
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
  ].join('\n');
}

// regression: offline-reload-frozen-page-holds-local-database
test('documents stay out of the back/forward cache; hashed assets are immutable', () => {
  const inlineScript = "document.documentElement.dataset.theme='dark';";
  const expectedHash = `'sha256-${createHash('sha256').update(inlineScript).digest('base64')}'`;
  const indexHtml = `<!doctype html><html><head><script>${inlineScript}</script><script src="/assets/index.js"></script></head></html>`;
  const expectedCsp = contentSecurityPolicy({
    html: indexHtml,
    apiOrigin: 'https://api.example.test',
  });
  expect(expectedCsp).toContain(expectedHash);
  expect(expectedCsp).toContain(
    "script-src 'self' 'wasm-unsafe-eval' " + expectedHash
  );
  expect(expectedCsp).toContain(
    "connect-src 'self' https://api.example.test wss://api.example.test"
  );
  const headers = distHeadersFile(EXPECTED_DIST_FILES, {
    indexHtml,
    apiOrigin: 'https://api.example.test',
  });
  expect(headers).toBe(expectedDistHeaders(expectedCsp));
});

test('the website may keep its live link on its own address', () => {
  const connect = (apiOrigin: string) =>
    contentSecurityPolicy({ apiOrigin })
      .split('; ')
      .find((rule) => rule.startsWith('connect-src'));
  const api = brandOrigin('api');
  const live = ['api', 'www', undefined].map(
    (label) => `wss://${brandHost(label)}`
  );

  expect(connect(api)).toBe(`connect-src 'self' ${api} ${live.join(' ')}`);
  expect(connect('http://127.0.0.1:5276')).toBe(
    "connect-src 'self' http://127.0.0.1:5276 ws://127.0.0.1:5276"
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

test('the database broker is reused between returns without asking again', () => {
  const headers = distHeadersFile([
    'index.html',
    'sql-workers/sql-host.html',
    'sql-workers/db-host-shared-worker.js',
  ]);

  expect(headers).toContain(
    '/sql-workers/db-host-shared-worker.js\n\t! Cache-Control\n\tCache-Control: public, max-age=86400\n'
  );
  expect(headers.split('/sql-workers/db-host-shared-worker.js\n')).toHaveLength(
    2
  );
});

test('installed apps can read the recordings and the shared answers, and nothing else, from the website', () => {
  const hash = 'a'.repeat(32);
  const headers = distHeadersFile([
    'index.html',
    'assets/index-DBZfr4vT.js',
    `voice/${hash}.mp3`,
    'voice/index.json',
    `answers/${hash}.json`,
    'answers/index.json',
  ]);

  for (const directory of ['voice', 'answers']) {
    expect(headers).toContain(
      [
        `/${directory}/*`,
        '\t! Cache-Control',
        '\tAccess-Control-Allow-Origin: *',
        '\tCross-Origin-Resource-Policy: cross-origin',
        '',
      ].join('\n')
    );
    expect(headers.split(`/${directory}/`)).toHaveLength(2);
    expect(distHeadersFile(['index.html'])).not.toContain(`/${directory}/`);
  }
  expect(headers.split('Access-Control-Allow-Origin')).toHaveLength(3);
});

// regression: returning-launch-asked-again-for-each-sql-program
test('SQL programs named by their content are kept without asking again', () => {
  const headers = distHeadersFile([
    'index.html',
    'sql-workers/sql-host.html',
    'sql-workers/sql-host.js',
    'sql-workers/programs/program-a1.js',
    'sql-workers/programs/chunk-b2.js',
  ]);

  expect(headers).toContain(
    '/sql-workers/programs/*\n\t! Cache-Control\n\tCache-Control: public, max-age=31536000, immutable\n'
  );
  expect(headers).not.toContain('program-a1.js');
  expect(headers).not.toContain('chunk-b2.js');
});

test('inlineScriptHashes handles spaced script end tags and skips external scripts', () => {
  const inlineCode = 'window.x=1;';
  const expectedHash = `'sha256-${createHash('sha256').update(inlineCode).digest('base64')}'`;
  const html = `<html><head><SCRIPT>${inlineCode}</script ><script src="/app.js"></script ><script>${inlineCode}</SCRIPT\n></head></html>`;

  expect(inlineScriptHashes(html)).toEqual([expectedHash]);
});

test('artifact-provenance.json keeps Cache-Control: no-store across releases', () => {
  const headers = distHeadersFile([
    'index.html',
    'artifact-provenance.json',
    'favicon.ico',
    'sw.js',
  ]);

  expect(headers).not.toContain('/artifact-provenance.json');
  expect(headers).toContain('/favicon.ico\n\t! Cache-Control');
});
