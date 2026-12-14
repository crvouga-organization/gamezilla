import { expect, test } from 'bun:test';
import { parseMobileIdentityJson } from './mobile-release-config';
import { mobileSetup } from './mobile-release-setup';
import type { Project } from './mobile-setup/github';

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

function fixture() {
  const writes: string[][] = [];
  const raw = JSON.stringify({
    brand: { name: '<Example>', domain: 'example.test' },
    technical: { namespace: 'example' },
    external: {
      sourceRepository: 'example/app',
      appleBundleId: 'app.example.mobile',
    },
  });
  const project: Project = {
    repo: 'example/app',
    raw,
    identity: parseMobileIdentityJson(raw),
    vault: '',
    prepareVault() {
      throw new Error('Unexpected filesystem access');
    },
    async save(name, value, env) {
      writes.push([name, value, env ?? '']);
    },
    async gh() {
      throw new Error('Unexpected API call');
    },
    async variable() {
      throw new Error('Unexpected variable read');
    },
    async secretNames() {
      return [];
    },
    async secrets() {
      throw new Error('Unexpected credential write');
    },
  };
  return { writes, connect: async () => project };
}

test('app links require explicit approval and a valid fingerprint before writing', async () => {
  const { writes, connect } = fixture();
  const app = mobileSetup(['links'], connect);
  await expect(app.submit(form({ scope: 'ios' }))).rejects.toThrow('Select');
  await app.submit(form({ scope: 'links', github: 'private-value' }));
  expect(app.view()).toContain('&lt;Example&gt;');
  expect(app.view()).not.toContain('private-value');
  const fingerprint = Array(32).fill('AB').join(':');
  await expect(app.submit(form({ fingerprint }))).rejects.toThrow('Confirm');
  await expect(
    app.submit(form({ fingerprint: 'bad', save: 'yes' }))
  ).rejects.toThrow('32');
  expect(writes).toEqual([]);
  expect((await app.submit(form({ fingerprint, save: 'yes' }))).done).toBe(
    true
  );
  expect(writes).toEqual([
    ['PLAY_APP_SIGNING_CERTIFICATES', fingerprint, 'production'],
  ]);
});

test('mobile forms reject missing credentials and invalid projects before external calls', async () => {
  const { writes, connect } = fixture();
  const ios = mobileSetup(['ios'], connect);
  await ios.submit(form({ scope: 'ios' }));
  expect(ios.view()).toContain('app.example.mobile');
  expect(ios.view()).toContain(
    'https://appstoreconnect.apple.com/access/integrations/api'
  );
  await expect(ios.submit(form({}))).rejects.toThrow('key or certificate');
  const android = mobileSetup(['android'], connect);
  await android.submit(form({ scope: 'android' }));
  await expect(
    android.submit(form({ save: 'yes', apply: 'yes', project: '--bad' }))
  ).rejects.toThrow('Invalid project');
  expect(writes).toEqual([]);
});
