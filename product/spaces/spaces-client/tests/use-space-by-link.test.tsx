import { afterEach, expect, test } from 'bun:test';
import { createSubscribeQueries } from '@platform/sync-engine-client/subscribe-queries';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import {
  type SpaceLinkRead,
  useSpaceByLink,
} from '@product/spaces-client/use-space-by-link';
import { cleanup, render, waitFor } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  settledQuerySubscription,
  syncEngineDouble,
} from './sync-engine-double';

afterEach(cleanup);

test('a visitor retries only the current link after the first answer', async () => {
  const requests: string[] = [];
  let held = 0;
  const subscribeQuery: SyncEngine['subscribeQuery'] = (
    name,
    params,
    options
  ) => {
    expect(name).toBe('spaceByLink');
    if (options?.asksAgain) requests.push(String(params['spaceId']));
    held += 1;
    return {
      ...settledQuerySubscription(),
      unsubscribe: () => {
        held -= 1;
      },
    };
  };
  const engine = syncEngineDouble({
    subscribeQuery,
    subscribeQueries: createSubscribeQueries(subscribeQuery),
  });
  const [spaceId, setSpaceId] = createSignal('garden');
  let link: SpaceLinkRead | undefined;
  function Visit() {
    link = useSpaceByLink(spaceId);
    return null;
  }
  const page = render(() => (
    <SyncEngineProvider value={engine}>
      <Visit />
    </SyncEngineProvider>
  ));
  await waitFor(() => expect(link?.answered()).toBe(true));
  expect(requests).toEqual([]);
  link?.askAgain();
  flush();
  expect(requests).toEqual(['garden']);
  expect(held).toBe(1);

  setSpaceId('terrace');
  flush();
  await waitFor(() => expect(link?.answered()).toBe(true));
  link?.askAgain();
  flush();
  expect(requests).toEqual(['garden', 'terrace']);
  expect(held).toBe(1);
  page.unmount();
  link?.askAgain();
  expect(held).toBe(0);
  expect(requests).toEqual(['garden', 'terrace']);
});
