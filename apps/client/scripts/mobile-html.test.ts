import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import { mobileDocumentHtml, mobileHtml } from './mobile-html.mts';

function scriptHash(source: string): string {
  return (
    "'sha256-" + createHash('sha256').update(source).digest('base64') + "'"
  );
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

const API = 'https://api.example.test';

test('spaced and attributed script end tags stay in the mobile CSP', () => {
  const boot = 'window.boot=1;';
  const other = 'window.other=2;';
  const html = [
    '<html><head>',
    `<SCRIPT>${boot}</script >`,
    '<script src="/app.js"></script >',
    `<script>${boot}</script foo="bar">`,
    `<script>${other}</script\t\n bar>`,
    `<script>${boot}</SCRIPT\n>`,
    '</head></html>',
  ].join('');
  const result = mobileDocumentHtml(html, API);
  const bootHash = scriptHash(boot);
  const otherHash = scriptHash(other);

  expect(count(result, bootHash)).toBe(1);
  expect(count(result, otherHash)).toBe(1);
  expect(result).not.toContain(scriptHash(''));
  expect(result).toContain(
    "script-src 'self' 'wasm-unsafe-eval' " + bootHash + ' ' + otherHash
  );
  expect(result).toContain("default-src 'self'");
  expect(result).toContain("object-src 'none'");
  expect(result).toContain("base-uri 'none'");
  expect(result).toContain("form-action 'none'");
  expect(result).toContain(
    `connect-src 'self' https://api.example.test wss://api.example.test ${webOrigin()}"`
  );
  expect(
    result.startsWith('<html><head><meta http-equiv="Content-Security-Policy"')
  ).toBe(true);
});

test('mobile bundles reject an API that is not an https origin', () => {
  expect(() => mobileHtml('http://api.example.test')).toThrow(
    'Mobile bundles require an HTTPS API origin'
  );
  expect(() => mobileHtml('https://api.example.test/v1')).toThrow(
    'Mobile bundles require an HTTPS API origin'
  );
});
