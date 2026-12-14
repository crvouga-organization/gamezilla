// @io-wall-ok network
import { expect, test } from 'bun:test';
import { startSetup, validToolRequest } from '../src/setup-web';
import { servesHost, tailnetIdentity } from '../src/tool-tailnet';

const local = new URL('http://127.0.0.1:35124');
const info = {
  BackendState: 'Running',
  Self: { DNSName: 'build.example.ts.net.', UserID: 8 },
  User: { 8: { LoginName: 'owner@example.test' } },
};
const remote = tailnetIdentity(JSON.stringify(info));

test('tailnet sessions require a running node with a named owner', () => {
  expect(remote.host).toBe('build.example.ts.net');
  expect(() =>
    tailnetIdentity(JSON.stringify({ ...info, BackendState: 'Stopped' }))
  ).toThrow();
  expect(() =>
    tailnetIdentity(JSON.stringify({ ...info, User: {} }))
  ).toThrow();
  expect(() =>
    tailnetIdentity(
      JSON.stringify({
        ...info,
        Self: { ...info.Self, DNSName: 'example.test.' },
      })
    )
  ).toThrow();
});

test('only private HTTPS requests for this host and owner can claim a remote link', () => {
  const host = remote.host + ':' + local.port;
  function forwarded(login: string, proto = 'https', authority = host) {
    return new Request('http://' + authority + '/open/example', {
      headers: {
        host: authority,
        'tailscale-user-login': login,
        'x-forwarded-proto': proto,
      },
    });
  }
  expect(validToolRequest(forwarded(remote.login), local, remote)).toBe(true);
  expect(validToolRequest(forwarded(remote.login), local)).toBe(false);
  expect(validToolRequest(forwarded(''), local, remote)).toBe(false);
  expect(
    validToolRequest(forwarded('someone@example.test'), local, remote)
  ).toBe(false);
  expect(validToolRequest(forwarded(remote.login, 'http'), local, remote)).toBe(
    false
  );
  expect(
    validToolRequest(
      forwarded(remote.login, 'https', local.host),
      local,
      remote
    )
  ).toBe(false);
});

test('automatic HTTPS requires the exact local Serve authority', () => {
  const host = remote.host;
  const serve = (key: string) => JSON.stringify({ Web: { [key]: {} } });
  expect(servesHost(serve(host + ':443'), host)).toBeTrue();
  for (const key of [
    'other.' + host + ':443',
    host + ':443.evil',
    host + ':4430',
    'https://' + host + ':443',
  ]) {
    expect(servesHost(serve(key), host)).toBeFalse();
  }
  expect(servesHost(JSON.stringify({ note: host + ':443' }), host)).toBeFalse();
  expect(servesHost('invalid', host)).toBeFalse();
});

test('private links render immediately and work with cookies blocked', async () => {
  let calls = 0;
  const app = startSetup(
    {
      port: 0,
      title: 'Workspace tools',
      view: () => '<button>Run</button>',
      async submit() {
        calls++;
        return calls === 1
          ? { html: 'Continue' }
          : { done: true, html: 'Ready', download: new Blob(['ok']) };
      },
    },
    remote
  );
  try {
    const target = new URL(app.url);
    const localOrigin = 'http://127.0.0.1:' + target.port;
    const headers = {
      host: target.host,
      'tailscale-user-login': remote.login,
      'x-forwarded-proto': 'https',
    };
    const open = () =>
      fetch(localOrigin + target.pathname, { headers, redirect: 'manual' });
    const first = await open();
    expect(first.status).toBe(200);
    expect(first.headers.get('set-cookie')).toContain('Secure');
    expect((await open()).status).toBe(404);
    const html = await first.text();
    expect(html).toContain('Workspace tools');
    const path = html.match(/action="(\/s\/[a-f0-9]+)"/)?.[1] ?? '';
    const url = localOrigin + path;
    const post = (token: string, origin = target.origin) => {
      const body = new FormData();
      body.set('_csrf', token);
      body.set('_download', 'yes');
      return fetch(url, {
        method: 'POST',
        body,
        headers: { ...headers, origin },
        redirect: 'manual',
      });
    };
    expect((await fetch(url, { headers })).status).toBe(404);
    expect((await post('invalid')).status).toBe(403);
    expect((await post(key(html), 'https://other.invalid')).status).toBe(403);
    const next = await (await post(key(html))).text();
    expect(next).toContain('Continue');
    expect((await post(key(html))).status).toBe(403);
    const ready = await (await post(key(next))).text();
    expect(ready).toContain('Download signed bundle');
    expect((await post(key(next))).status).toBe(403);
    expect(await (await post(key(ready))).text()).toBe('ok');
    expect(calls).toBe(2);
  } finally {
    app.close(1);
  }
});

const key = (page: string) =>
  page.match(/name="_csrf" value="([a-f0-9]+)"/)?.[1] ?? '';
