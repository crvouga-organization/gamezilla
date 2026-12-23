// @io-wall-ok network
import { expect, test } from 'bun:test';
import { startSetup } from '../src/setup-web';
import { type Page, SetupError } from '../src/tool-form';

async function open(submit: (data: FormData) => Promise<Page>, now = () => 0) {
  const app = startSetup({
    title: '<Title>',
    view: () => ({ task: 'execute', label: 'Submit' }),
    submit,
    now,
    port: 0,
  });
  const redirect = await fetch(app.url, { redirect: 'manual' });
  expect(redirect.status).toBe(303);
  const origin = new URL(app.url).origin;
  const location = redirect.headers.get('location') ?? '';
  const url = `${origin}${location}`;
  const cookie = redirect.headers.get('set-cookie')?.split(';')[0] ?? '';
  const get = () => fetch(url, { headers: { cookie } });
  async function csrf() {
    const res = await get();
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;Title&gt;');
    return /name="_csrf" value="([a-f0-9]+)"/.exec(html)?.[1] ?? '';
  }
  function post(value: string, from = origin, cancel = false) {
    const body = new FormData();
    body.set('_csrf', value);
    if (cancel) body.set('_cancel', 'yes');
    return fetch(url, {
      method: 'POST',
      body,
      headers: { cookie, origin: from },
      redirect: 'manual',
    });
  }
  return { app, url, csrf, post, get, origin, cookie };
}

test('one claim, session cookie, origin and rotating form token guard every operation', async () => {
  let calls = 0;
  const { app, url, get, post, csrf } = await open(
    () =>
      new Promise((resolve) => {
        calls++;
        if (calls === 1) throw new SetupError('Check <input>');
        if (calls === 2) throw new Error('private-secret');
        resolve({ content: 'Done', done: true });
      })
  );
  try {
    expect((await fetch(app.url)).status).toBe(404);
    expect((await fetch(url)).status).toBe(404);
    const first = await csrf();
    expect(first).toHaveLength(64);
    expect((await post(first, 'https://other.invalid')).status).toBe(403);
    expect((await post('bad')).status).toBe(403);
    expect(calls).toBe(0);
    expect((await post(first)).status).toBe(303);
    expect(await (await get()).text()).toContain('Check &lt;input&gt;');
    expect((await post(first)).status).toBe(403);
    await post(await csrf());
    expect(await (await get()).text()).not.toContain('private-secret');
    const last = await csrf();
    expect((await post(last)).status).toBe(303);
    expect((await post(last)).status).toBe(303);
    expect(calls).toBe(3);
    expect(await (await get()).text()).toContain('Done');
    expect(await app.finished).toBe(0);
  } finally {
    app.close(1);
  }
});

test('concurrent submissions cannot duplicate an operation', async () => {
  const started = Promise.withResolvers<undefined>();
  const proceed = Promise.withResolvers<undefined>();
  let calls = 0;
  const { app, csrf, post, get } = await open(async () => {
    calls++;
    started.resolve(undefined);
    await proceed.promise;
    return { content: 'ok' };
  });
  try {
    const key = await csrf();
    const pending = post(key);
    await started.promise;
    expect((await pending).status).toBe(303);
    expect((await post(key)).status).toBe(303);
    const progress = await get();
    expect(progress.headers.get('refresh')).toContain('1; url=/s/');
    expect(await progress.text()).toContain('In progress');
    expect(calls).toBe(1);
    proceed.resolve(undefined);
    expect(await (await get()).text()).toContain('ok');
  } finally {
    proceed.resolve(undefined);
    app.close(1);
  }
});

test('cancellation delivers the final page and exits without executing', async () => {
  let ran = false;
  const { app, get, post, csrf, origin } = await open(
    () =>
      new Promise((resolve) => {
        ran = true;
        resolve({ content: '' });
      })
  );
  await post(await csrf(), origin, true);
  expect(await (await get()).text()).toContain('Cancelled');
  expect(await app.finished).toBe(2);
  expect(ran).toBe(false);
});

test('expired sessions reject authenticated submissions', async () => {
  let now = 0;
  const { app, csrf, post } = await open(
    () => Promise.reject(new Error('expired')),
    () => now
  );
  try {
    const key = await csrf();
    now = 31 * 60 * 1000;
    expect((await post(key)).status).toBe(410);
  } finally {
    app.close(1);
  }
});

test('an idle dashboard expires cleanly and closes its listener', async () => {
  const app = startSetup({
    title: 'Dashboard',
    port: 0,
    ttl: 10,
    expiryCode: 0,
    view: () => '',
    submit: () => Promise.resolve({ content: '' }),
  });
  expect(await app.finished).toBe(0);
  await expect(fetch(app.url)).rejects.toThrow();
});

test('expiration automatically closes the listener', async () => {
  const app = startSetup({
    title: 'Temporary',
    port: 0,
    ttl: 10,
    view: () => '',
    submit: () => Promise.resolve({ content: '' }),
  });
  expect(await app.finished).toBe(1);
});

test('download is session protected, single use and closes the listener', async () => {
  const { app, url, csrf, get, post, cookie } = await open(
    () =>
      new Promise((resolve) => {
        resolve({
          done: true,
          content: 'Ready',
          download: new Blob(['bundle']),
        });
      })
  );
  try {
    expect(
      (await fetch(url, { headers: { host: 'wrong.invalid', cookie } })).status
    ).toBe(403);
    await post(await csrf());
    expect(await (await get()).text()).toContain('Download signed bundle');
    const path = url + '/bundle';
    expect((await fetch(path)).status).toBe(404);
    expect(await (await fetch(path, { headers: { cookie } })).text()).toBe(
      'bundle'
    );
    expect((await fetch(path, { headers: { cookie } })).status).toBe(404);
    expect(await app.finished).toBe(0);
  } finally {
    app.close(1);
  }
});

test('hot updates preserve a selected tool and its form through submission', async () => {
  let active = true;
  let calls = 0;
  const app = startSetup({
    title: 'Original',
    port: 0,
    get active() {
      return active;
    },
    view: () => 'original form',
    submit() {
      return new Promise((resolve) => {
        calls++;
        resolve({ content: 'Apple accepted the key' });
      });
    },
  });
  try {
    const entry = await fetch(app.url, { redirect: 'manual' });
    const cookie = entry.headers.get('set-cookie')?.split(';')[0] ?? '';
    const origin = new URL(app.url).origin;
    const url = `${origin}${entry.headers.get('location') ?? ''}`;
    const read = async () => (await fetch(url, { headers: { cookie } })).text();
    const data = new FormData();
    data.set(
      '_csrf',
      /name="_csrf" value="([a-f0-9]+)"/.exec(await read())?.[1] ?? ''
    );
    app.reload({
      title: 'Updated',
      view: () => 'new menu',
      submit() {
        return Promise.reject(new Error('wrong handler'));
      },
    });
    expect(await read()).toContain('original form');
    const send = () =>
      fetch(url, {
        method: 'POST',
        body: data,
        headers: { cookie, origin },
        redirect: 'manual',
      });
    expect((await send()).status).toBe(303);
    expect(await read()).toContain('Apple accepted the key');
    expect((await send()).status).toBe(403);
    expect(calls).toBe(1);
    active = false;
    expect(await read()).toContain('new menu');
  } finally {
    app.close(0);
  }
});

test('a live panel needs the session cookie and refreshes without submitting a form', async () => {
  let reads = 0;
  const app = startSetup({
    title: 'Status',
    port: 0,
    view: () => '',
    submit: () => Promise.reject(new Error('unexpected write')),
    liveStatus: () => Promise.resolve(String(++reads)),
  });
  try {
    const entry = await fetch(app.url, { redirect: 'manual' });
    const url = `${new URL(app.url).origin}${entry.headers.get('location') ?? ''}`;
    const headers = {
      cookie: entry.headers.get('set-cookie')?.split(';')[0] ?? '',
    };
    const page = await fetch(url, { headers });
    expect(await page.text()).toContain(new URL(url).pathname + '/status');
    expect((await fetch(url + '/status')).status).toBe(404);
    const panel = await fetch(url + '/status', { headers });
    expect(panel.headers.get('Refresh')).toBe('30');
    expect(panel.headers.get('content-type')).toContain('text/plain');
    expect(await panel.text()).toBe('1');
  } finally {
    app.close(0);
  }
});
