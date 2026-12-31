import { expect, test } from 'bun:test';
import { previewPort } from './preview-listener';
import { isolationHeaders } from './static-site';

// regression: static-web-server-runtime-declaration
test('the production static web server links real runtime exports', async () => {
  const result = await Bun.build({
    entrypoints: [`${import.meta.dirname}/static-web-server.ts`],
    target: 'bun',
  });
  expect(result.logs).toEqual([]);
  expect(result.success).toBe(true);
});

test('preview ports accept decimal ports and the explicit ephemeral port', () => {
  expect(previewPort(undefined)).toBe(5173);
  for (const value of ['0', '1', '65535'])
    expect(previewPort(value)).toBe(Number(value));
  for (const value of ['', ' ', '0x2a', '2e3', '-1', '1.5', '65536'])
    expect(() => previewPort(value)).toThrow('invalid STATIC_WEB_PORT');
});

test('only the SSO callback may keep its opener and proxy headers stay intact', () => {
  const original = new Headers({
    'cache-control': 'no-store',
    'Cross-Origin-Opener-Policy': 'unsafe-none',
  });
  for (const pathname of [
    '/',
    '/api/test',
    '/sso-callback/',
    '/sso-callback',
  ]) {
    const headers = isolationHeaders(pathname, original);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('Cross-Origin-Embedder-Policy')).toBe('require-corp');
    expect(headers.get('Cross-Origin-Opener-Policy')).toBe(
      pathname === '/sso-callback' ? 'same-origin-allow-popups' : 'same-origin'
    );
  }
  expect(original.get('Cross-Origin-Opener-Policy')).toBe('unsafe-none');
});
