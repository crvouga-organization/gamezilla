import { expect } from 'bun:test';
import { rewardSellers } from '@libs/app-root-shared-ts/reward-sellers';
import type { EnvOrigins } from '@libs/infra-shared-ts/env-file';
import type { HttpClient } from '@pkgs/http-client-shared-ts/types';

export async function checkRewardPlayer(
  http: HttpClient,
  origins: EnvOrigins,
  address: string,
  approved: string
) {
  const player = new URL(address);
  if (
    player.protocol !== 'https:' ||
    player.username ||
    player.password ||
    player.search ||
    player.hash ||
    [origins.web, origins.api, origins.apex].some(
      (origin) => new URL(origin).hostname === player.hostname
    )
  )
    throw new Error(
      'Use a separate HTTPS player host without credentials, query or fragment.'
    );
  // A redirect could forward the ticket in the fragment to a different site.
  const page = await http.fetch(player.href, { redirect: 'error' });
  expect(page.status).toBe(200);
  expect(page.headers.get('content-type')).toMatch(/^text\/html\b/i);
  const html = await page.text();
  for (const marker of [
    'applixir-ad-container',
    'initializeAndOpenPlayer',
    'https://cdn.applixir.com/applixir.app.v6.1.0.js',
    'adStatusCallbackFn',
    'adErrorCallbackFn',
    'id="watch"',
    'button.onclick',
  ])
    expect(html).toContain(marker);
  const expected = rewardSellers(approved);
  expect(expected.length).toBeGreaterThan(0);
  for (const file of [
    new URL('/ads.txt', player),
    new URL('/app-ads.txt', origins.apex),
    new URL('/ads.txt', origins.apex),
  ]) {
    // The production apex redirects to the canonical web host. Only
    // seller files can follow that single same-path redirect.
    const apex = file.origin === new URL(origins.apex).origin;
    let sellers = await http.fetch(file.href, {
      redirect: apex ? 'manual' : 'error',
    });
    if (apex && [301, 302, 307, 308].includes(sellers.status)) {
      const destination = new URL(file.pathname, origins.web);
      expect(sellers.headers.get('location')).toBe(destination.href);
      await sellers.body?.cancel();
      sellers = await http.fetch(destination.href, { redirect: 'error' });
    }
    expect(sellers.status).toBe(200);
    expect(sellers.headers.get('content-type')).toMatch(/^text\/plain\b/i);
    const records = rewardSellers(await sellers.text());
    for (const record of expected) expect(records).toContain(record);
  }
}
