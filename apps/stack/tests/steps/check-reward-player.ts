import { expect } from 'bun:test';
import {
  mobileSeller,
  webSeller,
} from '@product/app-root-shared/reward-sellers';
import type { EnvOrigins } from '@product/infra-shared/env-file';
import type { HttpClient } from '@platform/http-client-shared/types';

export async function checkRewardPlayer(
  http: HttpClient,
  origins: EnvOrigins,
  [client, android, ios]: [string, string, string]
) {
  for (const file of [
    new URL('/app-ads.txt', origins.apex),
    new URL('/ads.txt', origins.apex),
  ]) {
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
    const records = (await sellers.text()).split(/\r?\n/).map((s) => s.trim());
    const expected =
      file.pathname === '/ads.txt'
        ? [webSeller(client)]
        : [mobileSeller(android), mobileSeller(ios)];
    expect(expected).not.toContain(null);
    for (const record of expected) {
      if (!record) throw new Error('Missing seller');
      expect(records).toContain(record);
    }
  }
}
