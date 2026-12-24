import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  renderToolDocument,
  type ToolDocument,
} from '@platform/ui-tools-server/setup';
import { parseMobileIdentityJson } from './mobile-release-config';
import { iosTool } from './mobile-release-setup';
import type { Project } from './mobile-release-setup-io';
import { checkBundle, review } from './mobile-release-setup-steps';
import { androidTool } from './mobile-setup/android';
import { checkGoogleProject } from './mobile-setup/google-project';
import { linksTool } from './mobile-setup/links';
import { loadProgress, saveProgress } from './mobile-setup/progress';
import { agentRequest } from './tool-agent';

const show = (message: ToolDocument) =>
  renderToolDocument({ title: '', message });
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
  expect(show(app.view())).not.toContain('TestFlight');
  await app.submit(form({ scope: 'links', github: 'private-value' }));
  expect(show(app.view())).toContain('&lt;Example&gt;');
  expect(show(app.view())).not.toContain('private-value');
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
  expect(show(ios.view())).toContain('app.example.mobile');
  expect(show(ios.view())).toContain('#MembershipDetailsCard');
  expect(show(ios.view())).not.toContain('name="issuer"');
  await expect(ios.submit(form({ team: 'bad' }))).rejects.toThrow('Team ID');
  const selected = form({ team: 'AB12345678', bundle: 'app.example.mobile' });
  await ios.submit(selected);
  expect(show(ios.view())).toContain('name="issuer"');
  expect(show(ios.view())).not.toContain('name="team"');
  expect(show(ios.view())).toContain(
    '<dt>Name</dt><dd><code>&lt;Example&gt; CI</code>'
  );
  expect(show(ios.view())).toContain('<dt>Access</dt>');
  expect(show(ios.view())).toContain('<code>AB12345678</code>');
  expect(show(ios.view())).not.toContain('<Example>');

  await ios.submit(form({ changeTeam: 'yes' }));
  expect(show(ios.view())).toContain('name="team"');
  await ios.submit(selected);
  expect(show(ios.view())).toContain(
    'https://appstoreconnect.apple.com/access/integrations/api'
  );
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
  expect(show(ios.view())).not.toContain('secret material');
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

test('TestFlight resumes after restart without saving credentials or trusting past approval', async () => {
  const vault = mkdtempSync(join(tmpdir(), 'ios-progress-'));
  try {
    const p = { ...(await fixture().connect()), vault, prepareVault() {} };
    const connect = async () => p;
    const ios = iosTool(connect);
    await ios.submit(form({ scope: 'ios' }));
    const selected = { team: 'AB12345678', bundle: 'app.example.mobile' };
    await ios.submit(
      form({ ...selected, verified: 'yes', pem: 'private-key' })
    );
    expect(loadProgress(p)?.team).toBe(selected.team);
    const checkpoint = {
      ...selected,
      issuer: '12345678-1234-1234-1234-123456789abc',
      step: 'App record found',
      pem: 'private-key',
      password: 'private-password',
    };
    saveProgress(p, checkpoint);
    expect(loadProgress({ ...p, repo: 'other/app' })).toBeUndefined();
    const resumed = iosTool(connect);
    await resumed.submit(form({ scope: 'ios' }));
    expect(show(resumed.view())).toContain(checkpoint.issuer);
    expect(show(resumed.view())).toContain('App record found');
    expect(show(resumed.view())).toContain('name="pem"');
    expect(show(resumed.view())).not.toContain('name="verified"');
    expect(
      readFileSync(join(vault, 'testflight.sqlite')).includes('private-')
    ).toBeFalse();
    await resumed.submit(form({ changeTeam: 'yes' }));
    expect(loadProgress(p)).toBeUndefined();
    expect(show(resumed.view())).toContain('name="team"');
  } finally {
    await removeTree(vault);
  }
});

test('bundle inspection reports missing capabilities without creating Apple resources', async () => {
  const p = await fixture().connect();
  const bundle = 'app.example.mobile';
  const team = 'AB12345678';
  const apple = {
    async list(path: string) {
      if (path.startsWith('bundleIds?'))
        return [{ id: '1', attributes: { identifier: bundle, seedId: team } }];
      return [{ id: '2', attributes: { capabilityType: 'IN_APP_PURCHASE' } }];
    },
    async create(): Promise<never> {
      throw new Error('unexpected write');
    },
    async addTester() {
      throw new Error('unexpected invite');
    },
  };
  const t = {
    apple,
    team,
    bundle,
    owner: 'owner@example.test',
    issuer: '',
    pem: Buffer.alloc(0),
    keyId: '',
    evidence: '',
  };
  const check = await checkBundle(t);
  expect(check).toEqual({ prefix: team, missing: ['Associated Domains'] });
  const html = show(review(p, t, check));
  expect(html).toContain('enable only Associated Domains');
  expect(html).toContain(
    '<dt>Description</dt><dd><code>&lt;Example&gt;</code>'
  );
  expect(html).toContain('Explicit');
  expect(html).toContain('Check Apple again without making changes');
  await expect(checkBundle({ ...t, bundle: 'unexpected.app' })).rejects.toThrow(
    'different'
  );
  const empty = await checkBundle({
    ...t,
    apple: { ...apple, list: async () => [] },
  });
  expect(empty.prefix).toBe('');
  expect(show(review(p, t, { prefix: team, missing: [] }))).toContain(
    'Continue to app record'
  );
});

test('pausing and retrying restores fields per task and repo without credentials or consent', async () => {
  const vault = mkdtempSync(join(tmpdir(), 'mobile-drafts-'));
  try {
    const { connect, writes } = fixture();
    const p = { ...(await connect()), vault, prepareVault() {} };
    const open = async (tool: ReturnType<typeof linksTool>) => {
      await tool.submit(form({ github: 'private-github' }));
      return tool;
    };
    const android = await open(androidTool(async () => p));
    await android.pause?.(
      form({
        project: 'draft-project',
        key: 'generate',
        google: 'private-google',
        password: 'private-password',
        replace: 'on',
        build: 'on',
      })
    );
    const restored = await open(androidTool(async () => p));
    expect(show(restored.view())).toContain('value="draft-project"');
    expect(show(restored.view())).toContain('value="generate" selected');
    expect(show(restored.view())).not.toContain(' checked');
    const links = await open(linksTool(async () => p));
    const fingerprint = Array(32).fill('AA').join(':');
    await expect(links.submit(form({ fingerprint }))).rejects.toThrow(
      'Confirm'
    );
    expect(show(links.view())).toContain(fingerprint);
    const other = await open(
      linksTool(async () => ({ ...p, repo: 'other/example' }))
    );
    expect(show(other.view())).not.toContain(fingerprint);
    const resume = await open(linksTool(async () => p));
    expect(show(resume.view())).toContain(fingerprint);
    expect(show(resume.view())).not.toContain('draft-project');
    expect(writes).toHaveLength(0);
    await resume.submit(form({ fingerprint, save: 'on' }));
    expect(writes).toHaveLength(1);
    expect(show((await open(linksTool(async () => p))).view())).not.toContain(
      fingerprint
    );
    expect(
      readFileSync(join(vault, 'testflight.sqlite')).includes('private-')
    ).toBeFalse();
  } finally {
    await removeTree(vault);
  }
});

test('TestFlight saves partial steps before validation and rechecks identity after reconnect', async () => {
  const vault = mkdtempSync(join(tmpdir(), 'ios-drafts-'));
  try {
    const p = { ...(await fixture().connect()), vault, prepareVault() {} };
    const open = async () => {
      const tool = iosTool(async () => p);
      await tool.submit(form({ scope: 'ios' }));
      return tool;
    };
    const tool = await open();
    await tool.pause?.(
      form({ team: 'AB12345678', bundle: 'app.example.other' })
    );
    const next = await open();
    expect(show(next.view())).toContain('value="AB12345678"');
    expect(show(next.view())).toContain('value="app.example.other"');
    await next.submit(
      form({ team: 'AB12345678', bundle: 'app.example.other' })
    );
    const issuer = '12345678-1234-4123-8123-123456789abc';
    await expect(
      next.submit(form({ issuer, keyId: 'ABC1234567', pem: 'private-pem' }))
    ).rejects.toThrow();
    const retry = await open();
    expect(show(retry.view())).toContain(issuer);
    expect(show(retry.view())).toContain('ABC1234567');
    expect(show(retry.view())).toContain('name="pem"');
    await retry.submit(form({ changeTeam: 'yes' }));
    expect(show((await open()).view())).not.toContain('value="AB12345678"');
    expect(
      readFileSync(join(vault, 'testflight.sqlite')).includes('private-')
    ).toBeFalse();
  } finally {
    await removeTree(vault);
  }
});

test('paused Apple uploads survive reconnects until explicitly removed', async () => {
  const vault = mkdtempSync(join(tmpdir(), 'ios-resume-'));
  try {
    const p = { ...(await fixture().connect()), vault, prepareVault() {} };
    const open = async () => {
      const tool = iosTool(async () => p);
      await tool.submit(form({ scope: 'ios' }));
      return tool;
    };
    const first = await open();
    await first.submit(
      form({ team: 'AB12345678', bundle: 'app.example.other' })
    );
    const data = new FormData();
    data.set('pem', new File(['private-value'], 'AuthKey_ABC1234567.p8'));
    await first.pause?.(data);
    const restored = await open();
    const html = show(restored.view());
    expect(html).toContain('AuthKey_ABC1234567.p8');
    expect(html).not.toContain('private-value');
    expect(html).toContain('name="_attachment"');
    expect(
      readFileSync(join(vault, 'testflight.sqlite')).includes('private-value')
    ).toBeFalse();
    await restored.submit(form({ _removeFile: 'yes' }));
    expect(show((await open()).view())).not.toContain('name="_attachment"');
  } finally {
    await removeTree(vault);
  }
});
