import { expect, test } from 'bun:test';
import { renderToolDocument } from '@platform/ui-tools-server/setup';
import { googleAdsTool } from './google-ads-setup';
import { inspect, plan, type Values } from './google-ads-state';
import { parseMobileIdentityJson } from './mobile-release-config';
import type { Project } from './mobile-release-setup-io';

const publisher = 'pub-1234567890123456';
const prefix = 'ca-app-' + publisher;
const android = {
  ADMOB_ANDROID_APP_ID: prefix + '~1234567890',
  ADMOB_ANDROID_UNIT: prefix + '/2345678901',
};
const ios = {
  ADMOB_IOS_APP_ID: prefix + '~3456789012',
  ADMOB_IOS_UNIT: prefix + '/4567890123',
};
function form(values: Values = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
function fixture() {
  const saved: Values = { ADSENSE_CLIENT_ID: 'ca-' + publisher };
  const writes: string[] = [];
  const raw = JSON.stringify({
    brand: { name: '<Brand>', domain: 'example.test' },
    technical: { namespace: 'example' },
    external: {
      sourceRepository: 'example/app',
      appleBundleId: 'app.example.mobile',
    },
  });
  const unexpected = () => {
    throw new Error('unexpected operation');
  };
  const p: Project = {
    repo: 'example/app',
    identity: parseMobileIdentityJson(raw),
    raw,
    vault: '',
    prepareVault: unexpected,
    variable: unexpected,
    secretNames: unexpected,
    secrets: unexpected,
    async gh(args) {
      const prod = args[1]?.includes('/environments/production/variables');
      return Object.entries(saved)
        .filter(([key]) => key.endsWith('_APP_ID') !== prod)
        .map(([k, v]) => k + '\t' + v)
        .join('\n');
    },
    async save(key, value, env) {
      writes.push((env ?? 'repository') + '/' + key);
      saved[key] = value;
    },
  };
  const tool = googleAdsTool(async () => p);
  return {
    p,
    tool,
    writes,
    saved,
    show: () => renderToolDocument({ message: tool.view(), title: tool.title }),
  };
}
const confirm = form({ save: 'yes', confirmed: 'on' });
test('ads setup prefills settings, previews changes and upserts only changed variables', async () => {
  const { tool, writes, show } = fixture();
  await tool.submit(form());
  expect(show()).toContain('&lt;Brand&gt;');
  expect(show()).toContain('ca-' + publisher);
  expect(show()).toContain('https://api.example.test/api/rewards/callback');
  expect(show()).toContain('details?id=app.example.mobile');
  const ids = form({
    ...android,
    ADSENSE_CLIENT_ID: publisher,
    ADMOB_IOS_APP_ID: '',
    ADMOB_IOS_UNIT: '',
  });
  await tool.submit(ids);
  expect(show()).toContain('Review GitHub changes');
  await expect(tool.submit(form({ save: '1' }))).rejects.toThrow('confirm');
  expect(writes).toEqual([]);
  await tool.submit(confirm);
  expect(writes).toEqual([
    'repository/ADMOB_ANDROID_APP_ID',
    'production/ADMOB_ANDROID_UNIT',
  ]);
  await tool.submit(ids);
  expect(show()).not.toContain('Review GitHub changes');
  await tool.submit(form(ios));
  await tool.submit(confirm);
  expect(writes).toHaveLength(4);
  await expect(tool.submit(confirm)).rejects.toThrow();
});
test('ads setup stops on stale GitHub state and never writes unreviewed IDs', async () => {
  const { tool, writes, saved } = fixture();
  await tool.submit(form());
  await tool.submit(form(android));
  saved['ADMOB_ANDROID_APP_ID'] = prefix + '~0000000001';
  await expect(tool.submit(confirm)).rejects.toThrow('changed');
  expect(writes).toHaveLength(0);
  await tool.submit(form({ reload: 'yes' }));
  await expect(tool.submit(form({ mode: 'enable' }))).rejects.toThrow(
    'approval'
  );
});
test('a partial save can be resumed without repeating the verified write', async () => {
  const { tool, p, writes } = fixture();
  await tool.submit(form());
  await tool.submit(form(android));
  const save = p.save;
  p.save = async (name, value, env) => {
    if (env) throw new Error('Interrupted');
    await save(name, value, env);
  };
  await expect(tool.submit(confirm)).rejects.toThrow('ADMOB_ANDROID_UNIT');
  p.save = save;
  await tool.submit(form({ resume: 'yes' }));
  await tool.submit(form());
  await tool.submit(confirm);
  expect(writes).toEqual([
    'repository/ADMOB_ANDROID_APP_ID',
    'production/ADMOB_ANDROID_UNIT',
  ]);
});
test('invalid, mismatched, duplicate and sample IDs cannot become changes', () => {
  for (const values of [
    { ...android, ADMOB_ANDROID_UNIT: prefix + '/12' },
    {
      ...android,
      ADMOB_ANDROID_UNIT: 'ca-app-pub-0000000000000001/1234567890',
    },
    { ...android, ADMOB_IOS_APP_ID: android.ADMOB_ANDROID_APP_ID },
    { ADMOB_IOS_APP_ID: 'ca-app-pub-3940256099942544~1458002511' },
  ])
    expect(() => plan({}, values)).toThrow();
});
test('public checks follow only the www seller redirect and distinguish a pending release', async () => {
  const result = await inspect(
    'example.test',
    { ...android, ADSENSE_CLIENT_ID: 'ca-' + publisher },
    async (url) => {
      if (url === 'https://example.test/ads.txt')
        return Response.redirect('https://www.example.test/ads.txt', 301);
      if (url === 'https://www.example.test/ads.txt')
        return new Response(
          'google.com, ' + publisher + ', DIRECT, f08c47fec0942fa0',
          { headers: { 'Content-Type': 'text/plain' } }
        );
      if (url.endsWith('/ready'))
        return Response.json({ ready: false }, { status: 503 });
      return new Response(null, { status: 404 });
    }
  );
  expect(result).toEqual({ web: 'OK', apps: 'HTTP 404', ready: 'HTTP 503' });
});
