import { describe, expect, test } from 'bun:test';
import { fontPreloadTags } from '@product/app-shell-vite-server/preload-font';

describe('fontPreloadTags', () => {
  const bundle = {
    a: {
      type: 'asset',
      fileName: 'assets/sora-latin-wght-normal-AbC1.woff2',
    },
    b: {
      type: 'asset',
      fileName: 'assets/sora-latin-ext-wght-normal-x.woff2',
    },
    c: {
      type: 'asset',
      fileName: 'assets/inter-latin-wght-normal-y.woff2',
    },
    d: { type: 'chunk', fileName: 'assets/sora-latin-wght-normal.js' },
  } as const;

  test('preloads the matching woff2 after the opening shell can paint', () => {
    expect(
      fontPreloadTags({
        bundle,
        pattern: /sora-latin-wght-normal/,
        base: '/',
      })
    ).toEqual([
      {
        tag: 'link',
        attrs: {
          rel: 'preload',
          as: 'font',
          type: 'font/woff2',
          crossorigin: true,
          href: '/assets/sora-latin-wght-normal-AbC1.woff2',
        },
        injectTo: 'body',
      },
    ]);
  });
});
