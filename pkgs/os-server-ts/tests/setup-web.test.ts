// @io-wall-ok network
import { expect, test } from 'bun:test';
import { startSetup } from '../src/setup-web';
import { type Page, SetupError } from '../src/tool-form';

async function open(
  submit: (data: FormData) => Promise<Page>,
  now = () => 0,
  pause = (_data: FormData) => {}
) {
  const app = startSetup({
    title: '<Title>',
    view: () => ({ step: 'menu', tools: [], brand: '<button>Submit</button>' }),
    submit,
    pause,
    now,
    port: 0,
  });
  const redirect = await fetch(app.url, { redirect: 'manual' });
  expect(redirect.status).toBe(303);
  const origin = new URL(app.url).origin;
  const url = origin + redirect.headers.get('location');
  const cookie = redirect.headers.get('set-cookie')?.split(';')[0] ?? '';
  const get = () => fetch(url, { headers: { cookie } });
  async function csrf() {
    const res = await get();
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).toContain('class="light"');
    expect(html).toContain('src="/tools.js"');
    expect(html).toContain('href="/tools.css"');
    expect(html).not.toContain('<style>');
    expect(html).toContain('&lt;Title&gt;');
    return html.match(/data-csrf="([a-f0-9]+)"/)?.[1] ?? '';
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
  const { app, url, get, post, csrf } = await open(async () => {
    calls++;
    if (calls === 1) throw new SetupError('Check <input>');
    if (calls === 2) throw new Error('private-secret');
    return { message: 'Done', done: true };
  });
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
  const started = Promise.withResolvers<void>();
  const proceed = Promise.withResolvers<void>();
  let calls = 0;
  const { app, csrf, post, get } = await open(async () => {
    calls++;
    started.resolve();
    await proceed.promise;
    return { message: 'ok' };
  });
  try {
    const key = await csrf();
    const pending = post(key);
    await started.promise;
    expect((await pending).status).toBe(303);
    expect((await post(key)).status).toBe(303);
    const progress = await get();
    expect(progress.headers.get('refresh')).toContain('1; url=/s/');
    const html = await progress.text();
    expect(html).not.toContain('is-light');
    expect(html).toContain('progress');
    expect(calls).toBe(1);
    proceed.resolve();
    expect(await (await get()).text()).toContain('ok');
  } finally {
    proceed.resolve();
    app.close(1);
  }
});

test('cancellation delivers the final page and exits without executing', async () => {
  let ran = false;
  const { app, get, post, csrf, origin } = await open(async () => {
    ran = true;
    return { message: '' };
  });
  await post(await csrf(), origin, true);
  expect(await (await get()).text()).toContain('Cancelled');
  expect(await app.finished).toBe(2);
  expect(ran).toBe(false);
});

test('expired sessions reject authenticated submissions', async () => {
  let now = 0;
  const { app, csrf, post } = await open(
    async () => {
      throw new Error('expired');
    },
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

test('expiration automatically closes the listener', async () => {
  const app = startSetup({
    title: 'Temporary',
    port: 0,
    ttl: 10,
    view: () => ({ step: 'menu', tools: [], brand: '' }),
    submit: async () => ({ message: '' }),
  });
  expect(await app.finished).toBe(1);
});

test('download is session protected, single use and closes the listener', async () => {
  const { app, url, csrf, get, post, cookie } = await open(async () => ({
    done: true,
    message: 'Ready',
    download: new Blob(['bundle']),
  }));
  try {
    expect(
      (await fetch(url, { headers: { host: 'wrong.invalid', cookie } })).status
    ).toBe(403);
    await post(await csrf());
    expect(await (await get()).text()).toContain('/bundle');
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
    view: () => ({ step: 'menu', tools: [], brand: 'original form' }),
    async submit() {
      calls++;
      return { message: 'Apple accepted the key' };
    },
  });
  try {
    const entry = await fetch(app.url, { redirect: 'manual' });
    const cookie = entry.headers.get('set-cookie')?.split(';')[0] ?? '';
    const origin = new URL(app.url).origin;
    const url = origin + entry.headers.get('location');
    const read = async () => (await fetch(url, { headers: { cookie } })).text();
    const data = new FormData();
    data.set(
      '_csrf',
      (await read()).match(/data-csrf="([a-f0-9]+)"/)?.[1] ?? ''
    );
    app.reload({
      title: 'Updated',
      view: () => ({ step: 'menu', tools: [], brand: 'new menu' }),
      async submit() {
        throw new Error('wrong handler');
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

test('local UI assets and draft requests work without running the operation', async () => {
  let saves = 0;
  let runs = 0;
  const { app, url, origin, cookie, csrf } = await open(
    async () => {
      runs++;
      return { message: '' };
    },
    () => 0,
    () => {
      saves++;
    }
  );
  try {
    expect((await fetch(origin + '/tools.ts')).status).toBe(404);
    const key = await csrf();
    for (const token of ['stale', key]) {
      const body = new FormData();
      body.set('_csrf', token);
      const result = await fetch(url, {
        method: 'POST',
        body,
        headers: { cookie, origin, 'X-Draft': '1' },
      });
      expect(result.status).toBe(token === key ? 200 : 204);
    }
    expect(await csrf()).toBe(key);
    expect(saves).toBe(1);
    expect(runs).toBe(0);
  } finally {
    app.close(1);
  }
});
