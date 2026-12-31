import '@platform/bun-test-solid-client/bun-register';
import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  MODULE_REFRESH_TIMEOUT_MS,
  refreshStartupModules,
  startupModuleUrls,
} from '@product/app-root-client/refresh-startup-modules';

type StartupPageElement = {
  readonly tag: 'link' | 'script';
  readonly attributes: Readonly<Record<string, string>>;
};

function startupPage(elements: readonly StartupPageElement[]) {
  const root = document.createElement('div');
  for (const element of elements) {
    const node = document.createElement(element.tag);
    for (const [name, value] of Object.entries(element.attributes)) {
      node.setAttribute(name, value);
    }
    root.append(node);
  }
  return {
    URL: document.URL,
    baseURI: document.baseURI,
    querySelectorAll: root.querySelectorAll.bind(root),
  };
}

test('the modules and styles the page starts from are listed once, same origin only', () => {
  const origin = new URL(document.baseURI).origin;
  const page = startupPage([
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: '/assets/space-classes-DzzuQ2xS.js',
      },
    },
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: '/assets/space-classes-DzzuQ2xS.js',
      },
    },
    {
      tag: 'link',
      attributes: {
        rel: 'stylesheet',
        href: '/assets/index-CvVCyPSu.css',
      },
    },
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: 'https://cdn.example.test/other.js',
      },
    },
    {
      tag: 'link',
      attributes: {
        rel: 'icon',
        href: '/favicon.ico',
      },
    },
    {
      tag: 'script',
      attributes: {
        type: 'module',
        src: '/assets/index-R5Mb9FxZ.js',
      },
    },
    {
      tag: 'script',
      attributes: {
        src: '/classic.js',
      },
    },
  ]);
  expect(startupModuleUrls(page)).toEqual([
    `${origin}/assets/space-classes-DzzuQ2xS.js`,
    `${origin}/assets/index-CvVCyPSu.css`,
    `${origin}/assets/index-R5Mb9FxZ.js`,
  ]);
});

test('every startup module is re-fetched past the HTTP cache so a cached HTML copy is replaced', async () => {
  const page = startupPage([
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: '/assets/element-targets-Drog8A--.js',
      },
    },
    {
      tag: 'script',
      attributes: {
        type: 'module',
        src: '/assets/index-R5Mb9FxZ.js',
      },
    },
  ]);
  const requests: { url: string; cache: string }[] = [];
  await refreshStartupModules({
    document: page,
    timers: createHarnessClock().timers,
    fetch: async (url, init) => {
      requests.push({ url, cache: init.cache });
    },
  });
  expect(requests.map((request) => request.cache)).toEqual([
    'reload',
    'reload',
  ]);
  expect(requests.map((request) => new URL(request.url).pathname)).toEqual([
    '/assets/element-targets-Drog8A--.js',
    '/assets/index-R5Mb9FxZ.js',
  ]);
});

test('a failed or stalled re-fetch never blocks the reload', async () => {
  const page = startupPage([
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: '/assets/a.js',
      },
    },
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: '/assets/b.js',
      },
    },
  ]);
  const time = createHarnessClock();
  let aborted = false;
  const settled = refreshStartupModules({
    document: page,
    timers: time.timers,
    fetch: (url, init) => {
      if (url.endsWith('/a.js')) return Promise.reject(new Error('offline'));
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        });
      });
    },
  });
  time.clock.advance(MODULE_REFRESH_TIMEOUT_MS);
  await settled;
  expect(aborted).toBe(true);
});

test('one malformed URL cannot block the remaining cache refresh or leak its timeout', async () => {
  const time = createHarnessClock();
  const fetched: string[] = [];
  await refreshStartupModules({
    document: startupPage([
      {
        tag: 'script',
        attributes: {
          type: 'module',
          src: 'http://[',
        },
      },
      {
        tag: 'link',
        attributes: {
          rel: 'modulepreload',
          href: '/assets/good.js',
        },
      },
    ]),
    timers: time.timers,
    fetch: async (url) => {
      fetched.push(new URL(url).pathname);
    },
  });
  expect(fetched).toEqual(['/assets/good.js']);
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('an external base URL cannot redirect startup recovery away from the page origin', () => {
  const page = startupPage([
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: './external.js',
      },
    },
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: `${document.URL}local.js`,
      },
    },
  ]);
  expect(
    startupModuleUrls({ ...page, baseURI: 'https://cdn.example.test/' })
  ).toEqual([`${document.URL}local.js`]);
});

test('a synchronous fetch failure cannot cancel other startup refreshes', async () => {
  const time = createHarnessClock();
  const fetched: string[] = [];
  await refreshStartupModules({
    document: startupPage([
      {
        tag: 'link',
        attributes: {
          rel: 'modulepreload',
          href: '/a.js',
        },
      },
      {
        tag: 'link',
        attributes: {
          rel: 'modulepreload',
          href: '/b.js',
        },
      },
    ]),
    timers: time.timers,
    fetch: (url) => {
      if (url.endsWith('/a.js')) throw new Error('offline');
      fetched.push(new URL(url).pathname);
      return Promise.resolve();
    },
  });
  expect(fetched).toEqual(['/b.js']);
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('startup can reload at the deadline even if the transport ignores cancellation', async () => {
  const time = createHarnessClock();
  const stalled = Promise.withResolvers<void>();
  const settled = refreshStartupModules({
    document: startupPage([
      {
        tag: 'link',
        attributes: {
          rel: 'modulepreload',
          href: '/a.js',
        },
      },
    ]),
    timers: time.timers,
    fetch: () => stalled.promise,
  });
  time.clock.advance(MODULE_REFRESH_TIMEOUT_MS);
  await settled;
  stalled.resolve();
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('recovery finishes reading a successful asset before allowing reload', async () => {
  const time = createHarnessClock();
  const asset = new Response('module contents');
  await refreshStartupModules({
    document: startupPage([
      {
        tag: 'link',
        attributes: {
          rel: 'modulepreload',
          href: '/a.js',
        },
      },
    ]),
    timers: time.timers,
    fetch: async () => asset,
  });
  expect(asset.bodyUsed).toBe(true);
  expect(asset.body?.locked).toBe(false);
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('the recovery deadline covers a response body that never finishes', async () => {
  const time = createHarnessClock();
  const cancelled = Promise.withResolvers<void>();
  const body = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled.resolve();
    },
  });
  const pending = refreshStartupModules({
    document: startupPage([
      {
        tag: 'link',
        attributes: {
          rel: 'modulepreload',
          href: '/a.js',
        },
      },
    ]),
    timers: time.timers,
    fetch: async () => new Response(body),
  });
  await Promise.resolve();
  time.clock.advance(MODULE_REFRESH_TIMEOUT_MS);
  await pending;
  await cancelled.promise;
  expect(time.clock.pendingOneShotCount()).toBe(0);
});

test('markup-like attribute values are stored as text, never parsed as HTML', () => {
  const page = startupPage([
    {
      tag: 'link',
      attributes: {
        rel: 'modulepreload',
        href: '"><script>alert(1)</script>',
      },
    },
  ]);
  expect(page.querySelectorAll('script').length).toBe(0);
  expect(page.querySelectorAll('link').length).toBe(1);
});
