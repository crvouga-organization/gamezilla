import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { parseMobileIdentityJson } from './mobile-release-config';
import { iosTool } from './mobile-release-setup';
import { dispatch, type Project } from './mobile-release-setup-io';
import { checkBundle, review } from './mobile-release-setup-steps';
import { androidTool } from './mobile-setup/android';
import { checkGoogleProject } from './mobile-setup/google-project';
import { linksTool } from './mobile-setup/links';
import { loadProgress, saveProgress } from './mobile-setup/progress';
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
  expect(JSON.stringify(app.view())).not.toContain('TestFlight');
  await app.submit(form({ scope: 'links', github: 'private-value' }));
  expect(app.view()).toMatchObject({ brand: '<Example>' });
  expect(JSON.stringify(app.view())).not.toContain('private-value');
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
  expect(ios.view()).toMatchObject({
    step: 'team',
    bundle: 'app.example.mobile',
  });
  await expect(ios.submit(form({ team: 'bad' }))).rejects.toThrow('Team ID');
  const selected = form({ team: 'AB12345678', bundle: 'app.example.mobile' });
  await ios.submit(selected);
  expect(ios.view()).toMatchObject({
    step: 'key',
    team: 'AB12345678',
    brand: '<Example>',
  });
  await ios.submit(form({ changeTeam: 'yes' }));
  expect(ios.view()).toMatchObject({ step: 'team' });
  await ios.submit(selected);
  expect(ios.view()).toMatchObject({ step: 'key' });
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
  expect(JSON.stringify(ios.view())).not.toContain('secret material');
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
    expect(JSON.stringify(resumed.view())).toContain(checkpoint.issuer);
    expect(JSON.stringify(resumed.view())).toContain('App record found');
    expect(resumed.view()).toMatchObject({ step: 'key' });
    expect(resumed.view()).not.toHaveProperty('verified');
    expect(
      readFileSync(join(vault, 'testflight.sqlite')).includes('private-')
    ).toBeFalse();
    await resumed.submit(form({ changeTeam: 'yes' }));
    expect(loadProgress(p)).toBeUndefined();
    expect(resumed.view()).toMatchObject({ step: 'team' });
  } finally {
    await removeTree(vault);
  }
});

test('bundle inspection reports missing capabilities without creating Apple resources', async () => {
  const bundle = 'app.example.mobile';
  const team = 'AB12345678';
  const apple = {
    async list(path: string) {
      if (path.startsWith('bundleIds?'))
        return [{ id: '1', attributes: { identifier: bundle, seedId: team } }];
      expect(path).toBe('bundleIds/1/bundleIdCapabilities');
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
  const screen = review(t, check);
  expect(screen.action).toContain('enable only Associated Domains');
  expect(screen.ready).toBeFalse();
  expect(screen).not.toHaveProperty('apple');
  await expect(checkBundle({ ...t, bundle: 'unexpected.app' })).rejects.toThrow(
    'different'
  );
  const empty = await checkBundle({
    ...t,
    apple: { ...apple, list: async () => [] },
  });
  expect(empty.prefix).toBe('');
  expect(review(t, { prefix: team, missing: [] }).ready).toBeTrue();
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
    expect(JSON.stringify(restored.view())).toContain('draft-project');
    expect(restored.view()).toMatchObject({ key: 'generate' });
    expect(restored.view()).not.toHaveProperty('save');
    const links = await open(linksTool(async () => p));
    const fingerprint = Array(32).fill('AA').join(':');
    await expect(links.submit(form({ fingerprint }))).rejects.toThrow(
      'Confirm'
    );
    expect(JSON.stringify(links.view())).toContain(fingerprint);
    const other = await open(
      linksTool(async () => ({ ...p, repo: 'other/example' }))
    );
    expect(JSON.stringify(other.view())).not.toContain(fingerprint);
    const resume = await open(linksTool(async () => p));
    expect(JSON.stringify(resume.view())).toContain(fingerprint);
    expect(JSON.stringify(resume.view())).not.toContain('draft-project');
    expect(writes).toHaveLength(0);
    await resume.submit(form({ fingerprint, save: 'on' }));
    expect(writes).toHaveLength(1);
    expect(
      JSON.stringify((await open(linksTool(async () => p))).view())
    ).not.toContain(fingerprint);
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
    expect(JSON.stringify(next.view())).toContain('AB12345678');
    expect(JSON.stringify(next.view())).toContain('app.example.other');
    await next.submit(
      form({ team: 'AB12345678', bundle: 'app.example.other' })
    );
    const issuer = '12345678-1234-4123-8123-123456789abc';
    await expect(
      next.submit(form({ issuer, keyId: 'ABC1234567', pem: 'private-pem' }))
    ).rejects.toThrow();
    const retry = await open();
    expect(JSON.stringify(retry.view())).toContain(issuer);
    expect(JSON.stringify(retry.view())).toContain('ABC1234567');
    expect(retry.view()).toMatchObject({ step: 'key' });
    await retry.submit(form({ changeTeam: 'yes' }));
    expect(JSON.stringify((await open()).view())).not.toContain('AB12345678');
    expect(
      readFileSync(join(vault, 'testflight.sqlite')).includes('private-')
    ).toBeFalse();
  } finally {
    await removeTree(vault);
  }
});

test('issuer defaults only apply to the matching GitHub team', async () => {
  const project = await fixture().connect();
  const issuer = '12345678-1234-4123-8123-123456789abc';
  const connect = async () => ({
    ...project,
    async variable(name: string) {
      return name === 'APPLE_TEAM_ID' ? 'AB12345678' : issuer;
    },
  });
  const ios = iosTool(connect);
  await ios.submit(form({}));
  expect(JSON.stringify(ios.view())).toContain('AB12345678');
  await ios.submit(form({ team: 'AB12345678', bundle: 'app.example.mobile' }));
  expect(JSON.stringify(ios.view())).toContain(issuer);
  await ios.submit(form({ changeTeam: 'yes' }));
  await ios.submit(form({ team: 'CD12345678', bundle: 'app.example.mobile' }));
  expect(JSON.stringify(ios.view())).not.toContain(issuer);
});

test('live production fingerprints prefill, skip unchanged writes and reject stale updates', async () => {
  const { writes, connect } = fixture();
  const fp = (byte: string) => Array(32).fill(byte).join(':');
  let live = fp('AA');
  const open = async () => {
    const tool = linksTool(async () => ({
      ...(await connect()),
      variable: async () => live,
    }));
    await tool.submit(form({}));
    return tool;
  };
  const same = await open();
  expect(JSON.stringify(same.view())).toContain(live);
  const result = await same.submit(form({ fingerprint: live, save: 'on' }));
  expect(result.data).toEqual({ unchanged: 'PLAY_APP_SIGNING_CERTIFICATES' });
  const stale = await open();
  live = fp('BB');
  await expect(
    stale.submit(form({ fingerprint: fp('CC'), save: 'on' }))
  ).rejects.toThrow('changed');
  expect(writes).toHaveLength(0);
});

test('an active mobile run prevents a second workflow dispatch', async () => {
  const p = await fixture().connect();
  const calls: string[][] = [];
  const id = await dispatch(
    {
      ...p,
      async gh(args) {
        calls.push(args);
        return '1234';
      },
    },
    false
  );
  expect(id).toBe('1234');
  expect(calls).toHaveLength(1);
  expect(calls[0]?.slice(0, 2)).toEqual(['run', 'list']);
});

test('Apple uploads survive retries and restarts in the same vault', async () => {
  const vault = mkdtempSync(join(tmpdir(), 'ios-attachment-'));
  try {
    const p = { ...(await fixture().connect()), vault, prepareVault() {} };
    const tool = iosTool(async () => p);
    await tool.submit(form({ scope: 'ios' }));
    await tool.submit(
      form({ team: 'AB12345678', bundle: 'app.example.mobile' })
    );
    const issuer = '12345678-1234-4123-8123-123456789abc';
    const draft = form({ issuer });
    draft.set(
      'pem',
      new File(['fake-private-material'], 'AuthKey_ABC1234567.p8')
    );
    await tool.pause?.(draft);
    const info = tool.view().attachment;
    expect(info?.name).toBe('AuthKey_ABC1234567.p8');
    expect(JSON.stringify(tool.view())).not.toContain('fake-private-material');
    await expect(
      tool.submit(form({ issuer, _attachment: String(info?.revision) }))
    ).rejects.toThrow('Cannot read the private key');
    expect(tool.view().attachment).toEqual(info);
    const other = iosTool(async () => p);
    await other.submit(form({ scope: 'ios' }));
    expect(other.view().attachment).toEqual(info);
    const db = readFileSync(join(vault, 'testflight.sqlite'));
    expect(db.includes('AuthKey_')).toBeFalse();
    expect(db.includes('fake-private-material')).toBeFalse();
    await tool.pause?.(form({ _removeFile: 'yes' }));
    expect(tool.view().attachment).toBeUndefined();
    await expect(
      tool.submit(form({ issuer, _attachment: String(info?.revision) }))
    ).rejects.toThrow('attachment changed');
    await tool.pause?.(draft);
    await tool.submit(form({ changeTeam: 'yes' }));
    expect(other.view().attachment).toBeUndefined();
    expect(tool.view().attachment).toBeUndefined();
  } finally {
    await removeTree(vault);
  }
});

test('TestFlight dispatch uses the CLI field flag and skips Android', async () => {
  const p = await fixture().connect();
  const calls: string[][] = [];
  await dispatch(
    {
      ...p,
      async gh(args) {
        calls.push(args);
        return args[1] === 'view' ? '      testflight_only:' : '';
      },
    },
    false
  );
  expect(calls.at(-1)).toEqual([
    'workflow',
    'run',
    'mobile.yml',
    '--repo',
    p.repo,
    '--ref',
    'main',
    '-f',
    'testflight_only=true',
  ]);
});
