import { expect, test } from 'bun:test';
import { renderToolDocument } from '@pkgs/ui-tools-server-ts/setup';
import { parseMobileIdentityJson } from './mobile-release-config';
import { iosTool } from './mobile-release-setup';
import type { Project } from './mobile-release-setup-io';
import { androidTool } from './mobile-setup/android';
import { checkGoogleProject } from './mobile-setup/google-project';
import { linksTool } from './mobile-setup/links';
import { agentRequest } from './tool-agent';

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
  const app = linksTool(connect);
  expect(
    renderToolDocument({ title: app.title, message: app.view() })
  ).not.toContain('TestFlight');
  await app.submit(form({ scope: 'links', github: 'private-value' }));
  expect(
    renderToolDocument({ title: app.title, message: app.view() })
  ).toContain('&lt;Example&gt;');
  expect(
    renderToolDocument({ title: app.title, message: app.view() })
  ).not.toContain('private-value');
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
  const ios = iosTool(connect);
  await ios.submit(form({ scope: 'ios' }));
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).toContain('app.example.mobile');
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).toContain('#MembershipDetailsCard');
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).not.toContain('name="issuer"');
  await expect(ios.submit(form({ team: 'bad' }))).rejects.toThrow('Team ID');
  const selected = form({ team: 'AB12345678', bundle: 'app.example.mobile' });
  await ios.submit(selected);
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).toContain('name="issuer"');
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).not.toContain('name="team"');
  await ios.submit(form({ changeTeam: 'yes' }));
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).toContain('name="team"');
  await ios.submit(selected);
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).toContain('https://appstoreconnect.apple.com/access/integrations/api');
  await expect(ios.submit(form({}))).rejects.toThrow('key or certificate');
  const android = androidTool(connect);
  await android.submit(form({ scope: 'android' }));
  await expect(
    android.submit(form({ save: 'yes', apply: 'yes', project: '--bad' }))
  ).rejects.toThrow('Invalid project');
  expect(writes).toEqual([]);
});

test('headless app links share the production write and validation', async () => {
  const { writes, connect } = fixture();
  const registry = { list: () => [], select: async () => linksTool(connect) };
  const args = ['--run', 'links', '--stdin', '--apply'];
  const fingerprint = Array(32).fill('AB').join(':');
  expect(
    (await agentRequest(args, registry, async () => ({ fingerprint: 'bad' })))
      .ok
  ).toBeFalse();
  expect(writes).toHaveLength(0);
  const result = await agentRequest(args, registry, async () => ({
    fingerprint,
    github: 'private',
  }));
  expect(result).toEqual({
    ok: true,
    data: { updated: 'PLAY_APP_SIGNING_CERTIFICATES' },
  });
  expect(writes).toEqual([
    ['PLAY_APP_SIGNING_CERTIFICATES', fingerprint, 'production'],
  ]);
});

test('invalid signing inputs stop before network access and never echo key material', async () => {
  const { connect } = fixture();
  const ios = iosTool(connect);
  await ios.submit(form({ scope: 'ios' }));
  await ios.submit(form({ team: 'AB12345678', bundle: 'app.example.mobile' }));
  const key = form({ issuer: '12345678-1234-1234-1234-123456789abc' });
  key.set('pem', new Blob(['secret material']), 'AuthKey_AB12345678.p8');
  await expect(ios.submit(key)).rejects.toThrow('Cannot read the private key');
  expect(
    renderToolDocument({ title: ios.title, message: ios.view() })
  ).not.toContain('secret material');
  const android = androidTool(connect);
  await android.submit(form({ scope: 'android' }));
  await expect(
    android.submit(
      form({ save: 'yes', build: 'yes', apply: 'yes', project: 'example-app' })
    )
  ).rejects.toThrow('Select an upload key');
});

test('Android verifies the project identity and rejects expired access without exposing provider errors', async () => {
  const check = (response: Response) =>
    checkGoogleProject('example-app', 'private', async (url, options) => {
      expect(url).toBe(
        'https://cloudresourcemanager.googleapis.com/v3/projects/example-app'
      );
      expect(options.redirect).toBe('error');
      expect(new Headers(options.headers).get('Authorization')).toBe(
        'Bearer private'
      );
      return response;
    });
  await expect(check(new Response('private', { status: 401 }))).rejects.toThrow(
    'Google rejected'
  );
  await expect(
    check(Response.json({ projectId: 'other', state: 'ACTIVE' }))
  ).rejects.toThrow('requested active project');
  await check(Response.json({ projectId: 'example-app', state: 'ACTIVE' }));
});
