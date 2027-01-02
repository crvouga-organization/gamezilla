import { expect, test } from 'bun:test';
import { createBrowserRequestHandler } from '@platform/ui-testing-bun-webview-server/browser-process-server';
import { chromeScreencast } from '@platform/ui-testing-bun-webview-server/chrome-screencast';
import { fakeDriver, stillLayout } from './browser-driver.fixture';

function recordingView(commands: string[]) {
  const events = new EventTarget();
  let busy = false;
  return Object.assign(events, {
    async cdp(method: string): Promise<unknown> {
      if (busy) throw new Error('Invalid state: a cdp() is already pending');
      busy = true;
      commands.push(method);
      if (method === 'Page.navigate') {
        events.dispatchEvent(
          new MessageEvent('Page.screencastFrame', {
            data: { sessionId: 1, metadata: { timestamp: 2 }, data: 'jpeg' },
          })
        );
      }
      await Promise.resolve();
      busy = false;
      return {};
    },
  });
}

// regression: boot-review-frame-ack-collision
test('Chrome can present a recorded frame while processing a navigation command', async () => {
  const commands: string[] = [];
  const view = recordingView(commands);
  const messages: unknown[] = [];
  const handler = createBrowserRequestHandler(
    async () => ({
      view,
      screencast: chromeScreencast(view),
      driver: fakeDriver(),
      layout: stillLayout,
      close: async () => {},
    }),
    (message) => messages.push(message)
  );
  await handler.handle({ id: 1, open: {} });
  const screencast = { target: 'screencast', path: [], args: [] };
  await handler.handle({ id: 2, call: { ...screencast, method: 'start' } });
  await handler.handle({
    id: 3,
    call: {
      target: 'view',
      path: [],
      method: 'cdp',
      args: ['Page.navigate', { url: 'https://example.test' }],
    },
  });
  await handler.handle({ id: 4, call: { ...screencast, method: 'stop' } });
  expect(messages.at(-1)).toMatchObject({
    id: 4,
    value: [{ timestamp: 2, jpeg: 'jpeg' }],
  });
  expect(commands).toEqual([
    'Page.startScreencast',
    'Page.navigate',
    'Page.screencastFrameAck',
    'Page.stopScreencast',
  ]);
});

test('screencast supports dropOldest ring-buffer mode and allowEmpty for long journeys', async () => {
  const events = new EventTarget();
  const params: unknown[] = [];
  const view = Object.assign(events, {
    async cdp(method: string, args?: unknown): Promise<unknown> {
      if (method === 'Page.startScreencast') params.push(args);
      return {};
    },
  });
  const screencast = chromeScreencast(view);
  await screencast.start({
    quality: 65,
    maxWidth: 960,
    maxHeight: 720,
    everyNthFrame: 3,
    maxBytes: 10,
    dropOldest: true,
    allowEmpty: true,
  });
  expect(params).toEqual([
    {
      format: 'jpeg',
      quality: 65,
      everyNthFrame: 3,
      maxWidth: 960,
      maxHeight: 720,
    },
  ]);
  for (const [index, data] of ['12345', '67890', 'abcde'].entries()) {
    events.dispatchEvent(
      new MessageEvent('Page.screencastFrame', {
        data: {
          sessionId: index + 1,
          metadata: { timestamp: index + 1 },
          data,
        },
      })
    );
  }
  const frames = await screencast.stop();
  expect(frames).toEqual([
    { timestamp: 2, jpeg: '67890' },
    { timestamp: 3, jpeg: 'abcde' },
  ]);

  await screencast.start({ allowEmpty: true });
  expect(await screencast.stop()).toEqual([]);
});
