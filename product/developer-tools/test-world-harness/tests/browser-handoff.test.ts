import { expect, test } from 'bun:test';
import { createHarnessBrowser } from '@product/test-world-harness/browser';

test('the actor browser finishes a cross-origin HTML callback without a second form submission', async () => {
  const callback = 'https://app.example.invalid/sso-callback';
  const browser = createHarnessBrowser({
    appOrigin: () => 'https://app.example.invalid',
    network: () =>
      Promise.resolve(
        new Response('<a>Return to the app</a>', {
          headers: {
            'content-type': 'text/html',
            refresh: `0;url=${callback}?code=accepted`,
          },
        })
      ),
  });
  expect(
    await browser.openAuthSession(
      'https://api.example.invalid/auth/callback/google',
      callback
    )
  ).toEqual({ type: 'success', url: `${callback}?code=accepted` });
  await Promise.resolve();
  expect(browser.tab()).toBeNull();
});

function formRelayResponse(url: string, callback: string): Response {
  if (url.endsWith('/launch'))
    return new Response('<form></form>', {
      headers: { 'content-type': 'text/html' },
    });
  if (url.includes('relay.example.invalid'))
    return new Response(null, {
      status: 307,
      headers: {
        location: 'https://api.example.invalid/auth/callback/apple',
      },
    });
  return new Response(null, {
    headers: {
      'content-type': 'text/html',
      refresh: `0;url=${callback}?code=accepted`,
    },
  });
}

test('a relayed form post keeps its fields before the document refresh begins a GET', async () => {
  const requests: {
    url: string;
    method: string;
    body: BodyInit | null | undefined;
  }[] = [];
  const callback = 'https://app.example.invalid/sso-callback';
  const browser = createHarnessBrowser({
    appOrigin: () => 'https://app.example.invalid',
    network: (url, init) => {
      requests.push({
        url: String(url),
        method: init?.method ?? 'GET',
        body: init?.body,
      });
      return Promise.resolve(formRelayResponse(String(url), callback));
    },
  });
  const result = browser.openAuthSession(
    'https://api.example.invalid/launch',
    callback
  );
  browser.post('https://relay.example.invalid/auth/callback/apple', {
    state: 'dev-state',
    code: 'provider-code',
  });
  expect(await result).toEqual({
    type: 'success',
    url: `${callback}?code=accepted`,
  });
  expect(requests.filter(({ method }) => method === 'POST')).toEqual([
    {
      url: 'https://relay.example.invalid/auth/callback/apple',
      method: 'POST',
      body: 'state=dev-state&code=provider-code',
    },
    {
      url: 'https://api.example.invalid/auth/callback/apple',
      method: 'POST',
      body: 'state=dev-state&code=provider-code',
    },
  ]);
});

test('the actor browser asks before it leaves unfinished work, and staying calls the sign-in off', async () => {
  const callback = 'https://app.example.invalid/sso-callback';
  const launch = 'https://api.example.invalid/auth/callback/google';
  const browser = createHarnessBrowser({
    appOrigin: () => 'https://app.example.invalid',
    network: (url) => Promise.resolve(formRelayResponse(String(url), callback)),
  });
  const finish = browser.askBeforeLeaving(() => true);
  const stays = browser.openAuthSession(launch, callback);
  expect(browser.tab()?.page).toEqual({ kind: 'question', url: launch });
  expect(browser.address()).toBeNull();
  browser.close();
  expect(await stays).toEqual({ type: 'cancel' });
  const leaves = browser.openAuthSession(launch, callback);
  browser.navigate(launch);
  expect((await leaves).type).toBe('success');
  finish();
  void browser.openExternalUrl(launch);
  expect(browser.tab()?.page.kind).toBe('loading');
});

test.each(['document', 'error'])(
  'closing the sign-in window discards a late provider %s',
  async (outcome) => {
    const callback = 'https://app.example.invalid/sso-callback';
    const launch = 'https://api.example.invalid/launch';
    const response = Promise.withResolvers<Response>();
    const browser = createHarnessBrowser({
      appOrigin: () => 'https://app.example.invalid',
      network: () => response.promise,
    });
    const result = browser.openAuthSession(launch, callback);
    expect(browser.tab()?.page.kind).toBe('loading');
    browser.close();
    expect(await result).toEqual({ type: 'cancel' });
    if (outcome === 'error') response.reject(new Error('Disconnected'));
    else response.resolve(formRelayResponse(launch, callback));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(browser.tab()).toBeNull();
    expect(browser.address()).toBeNull();
  }
);

test('a cancelled provider redirect cannot complete the next sign-in', async () => {
  const callback = 'https://app.example.invalid/sso-callback';
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  const browser = createHarnessBrowser({
    appOrigin: () => 'https://app.example.invalid',
    network: (url) =>
      String(url).endsWith('/first') ? first.promise : second.promise,
  });
  const start = (id: string) =>
    browser.openAuthSession(`https://api.example.invalid/${id}`, callback);
  const cancelled = start('first');
  browser.close();
  expect(await cancelled).toEqual({ type: 'cancel' });
  const retry = start('second');
  first.resolve(Response.redirect(`${callback}?code=first`));
  second.resolve(Response.redirect(`${callback}?code=second`));
  expect(await retry).toEqual({
    type: 'success',
    url: `${callback}?code=second`,
  });
});
