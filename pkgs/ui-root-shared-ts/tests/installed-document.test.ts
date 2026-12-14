import { expect, test } from 'bun:test';
import { compileOpening } from '../src/document-build';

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

test('an incomplete link cannot consume the following document', () => {
  const malformed = '<link'.repeat(20000) + ' href="/pwa/'.repeat(20000);
  const script = '<script src="/boot.js"></script>';
  expect(shell.format(malformed + script)).toBe(malformed + script);
});
