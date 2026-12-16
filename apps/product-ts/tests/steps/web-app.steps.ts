import { expect } from 'bun:test';
import { readLocation } from '@apps/product-ts/live-browser';
import { appBooted } from '@libs/runtime-harness-ts/anonymous-gestures';
import { httpProbe } from '@libs/secrets-server-ts/http-probe';
import { Then } from './define';
import type { LiveWorld } from './live-world';

const PROBE_TIMEOUT_MS = 15_000;

async function expectPageAt(w: LiveWorld, path: string): Promise<void> {
  const result = await httpProbe(`${w.origins.web}${path}`, PROBE_TIMEOUT_MS);
  expect(result.status).toBe(200);
  expect(result.body ?? '').toContain('id="root"');
}

Then('people can open the app at its address', async (w) => {
  await expectPageAt(w, '/');
  await w.journey.open('anonymous');
  await w.journey.act('open the app at its main address', appBooted);
  expect(new URL(await readLocation(w.hostView())).origin).toBe(
    new URL(w.origins.web).origin
  );
});

Then('the address without "www" leads people to the app', async (w) => {
  const result = await httpProbe(`${w.origins.apex}/`, PROBE_TIMEOUT_MS);
  expect(result.status ?? 0).toBeGreaterThanOrEqual(200);
  expect(result.status ?? 0).toBeLessThan(400);
  await w.journey.open('anonymous');
  await w.journey.openLink(`${w.origins.apex}/`);
  await w.journey.act('arrive from the alternate address', appBooted);
  expect(new URL(await readLocation(w.hostView())).origin).toBe(
    new URL(w.origins.web).origin
  );
});
