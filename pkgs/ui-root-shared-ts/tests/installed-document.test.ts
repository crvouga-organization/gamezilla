import { expect, test } from 'bun:test';
import { compileOpening, pairAppleLaunchImages } from '../src/document-build';

const shell = compileOpening('installed');

test('installed builds keep ordinary links and drop web install assets', () => {
  const kept =
    '<link rel="icon" href="/favicon.ico"><link rel="preload" href="/font.woff2">';
  const web = [
    '<link rel="manifest" href="/manifest">',
    '<link href="/pwa/icon.png" rel="icon">',
    '<link rel="apple-touch-icon" href="/touch">',
    '<link\n  rel="apple-touch-startup-image" href="/startup">',
  ].join('');
  expect(shell.format(web + kept)).toBe(kept);
  expect(compileOpening('application').format(web + kept)).toBe(web + kept);
});

test('each apple launch image is paired with the other theme for the same screen', () => {
  const html = pairAppleLaunchImages(
    '<link rel="apple-touch-startup-image" href="/pwa/apple-splash-dark-8-16.png"\n    media="(orientation: portrait)" />'
  );
  expect(html).toContain(
    'href="/pwa/apple-splash-dark-8-16.png"\n    media="(prefers-color-scheme: dark) and (orientation: portrait)"'
  );
  expect(html).toContain(
    'href="/pwa/apple-splash-light-8-16.png"\n    media="(prefers-color-scheme: light) and (orientation: portrait)"'
  );
});

test('pairing one launch image leaves the earlier links in place', () => {
  const html = pairAppleLaunchImages(
    '<link rel="manifest" href="/pwa/manifest.webmanifest" />\n' +
      '<link rel="apple-touch-startup-image"\n' +
      '    href="/pwa/apple-splash-dark-8-16.png"\n' +
      '    media="(orientation: portrait)" />'
  );
  const manifest = '<link rel="manifest" href="/pwa/manifest.webmanifest" />';
  expect(html.startsWith(manifest)).toBe(true);
  expect(html).toContain('apple-splash-light-8-16.png');
  expect(html).toContain('apple-splash-dark-8-16.png');
  expect(pairAppleLaunchImages(html)).toBe(html);
});

test('an incomplete link cannot consume the following document', () => {
  const malformed = '<link'.repeat(20000) + ' href="/pwa/'.repeat(20000);
  const script = '<script src="/boot.js"></script>';
  expect(shell.format(malformed + script)).toBe(malformed + script);
});
