import { expect, test } from 'bun:test';
import { recover } from '@product/infra-server/recover';
import { NEW_VERSION, OLD_VERSION, REQUEST } from './promotion-world.ts';

test('healthy probes cannot clear an empty history or an unattributed traffic split', async () => {
  const split = {
    created_on: '2026-12-01T00:01:00Z',
    versions: [
      { version_id: OLD_VERSION, percentage: 90 },
      { version_id: NEW_VERSION, percentage: 10 },
    ],
    annotations: { 'workers/message': 'manual split' },
  };
  for (const deployments of [[], [split]]) {
    await expect(
      recover({
        ...REQUEST,
        ports: { probe: async () => true, sleep: async () => undefined },
        call: async (method) => {
          if (method !== 'GET') throw new Error('unexpected write');
          return { deployments };
        },
      })
    ).rejects.toThrow('Cannot establish production traffic');
  }
});

import { sha256 } from '@product/infra-server/cloudflare-wire';
import {
  missingOpeningParts,
  openingStatus,
} from '@product/infra-server/opening';

test('only the exact deployed broken opening is eligible for automatic recovery', () => {
  const page =
    ['compact', 'wide']
      .map(
        (layout) =>
          `<template id="fresh-landing-${layout}"><button></button><nav></nav></template>`
      )
      .join('') + '<script type="module" src="/app.js"></script>';
  const encode = (html: string) => new TextEncoder().encode(html);
  expect(openingStatus(encode(page), '')).toBe('healthy');
  for (const marker of [
    'compact',
    'wide',
    '<button',
    '<nav',
    'type="module"',
  ]) {
    const broken = encode(page.replace(marker, ''));
    expect(openingStatus(broken, sha256(broken))).toBe('broken');
    expect(openingStatus(broken, sha256(page))).toBe('unattributed');
    expect(openingStatus(broken, '')).toBe('unattributed');
  }
});

test('every reduced opening incident replays only against its attributed bytes', () => {
  const parts = [
    [
      'compact',
      '<template id="fresh-landing-compact"><button></button><nav></nav></template>',
    ],
    [
      'wide',
      '<template id="fresh-landing-wide"><button></button><nav></nav></template>',
    ],
    ['module', '<script type="module" src="/app.js"></script>'],
  ] as const;
  const complete = parts.map(([, html]) => html).join('');
  for (let mask = 1; mask < 8; mask++) {
    const missing = parts.filter((_, i) => (mask & (1 << i)) !== 0);
    const html = missing.reduce(
      (page, [, section]) => page.replace(section, ''),
      complete
    );
    const bytes = new TextEncoder().encode(html);
    expect(missingOpeningParts(bytes)).toEqual(missing.map(([name]) => name));
    expect(openingStatus(bytes, sha256(bytes))).toBe('broken');
    expect(openingStatus(bytes, sha256(complete))).toBe('unattributed');
  }
});
