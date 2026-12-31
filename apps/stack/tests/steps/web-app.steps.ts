import { expect } from 'bun:test';
import { installedLane } from '@apps/client/native-lane';
import { readLocation } from '@apps/stack/live-browser';
import { appBooted } from '@product/app-shell-harness/anonymous-gestures';
import { httpProbe } from '@product/infra-secrets-server/http-probe';
import { Then } from './define';
import type { LiveWorld } from './live-world';

const version = installedLane();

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

Then('the app tells crawlers what they may visit', async (w) => {
  const response = await w.http.fetch(`${w.origins.web}/robots.txt`);
  const body = await response.text();
  expect(response.status).toBe(200);
  expect(body).toContain('User-agent: *');
});

function hasNonEmptyTextField(record: object, field: string): boolean {
  const val = Object.getOwnPropertyDescriptor(record, field)?.value;
  return typeof val === 'string' && val.length > 0;
}

function isUpdateManifest(value: unknown): value is {
  readonly version: string;
  readonly url: string;
  readonly checksum: string;
} {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  return ['version', 'url', 'checksum'].every((field) =>
    hasNonEmptyTextField(value, field)
  );
}

Then('devices can ask for the newest version of the app', async (w) => {
  const response = await w.http.fetch(
    `${w.origins.web}/api/mobile-update/${version}`,
    { method: 'POST' }
  );
  const body: unknown = await response.json();
  expect(response.status).toBe(200);
  expect(isUpdateManifest(body)).toBe(true);
  if (!isUpdateManifest(body)) throw new Error('Missing update manifest');
  expect(body.version.startsWith(version + '+')).toBe(true);
  expect(body.checksum).toMatch(/^[a-f0-9]{64}$/);
  expect(body.url).toBe(
    new URL('/assets/mobile-' + body.checksum + '.zip', w.origins.web).href
  );
});
