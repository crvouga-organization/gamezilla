// @io-wall-ok network
import { afterEach, expect, test } from 'bun:test';
import { refuseOutsideNetwork } from '../src/outside-network';

const { fetch: realFetch, WebSocket: RealSocket } = globalThis;

afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.WebSocket = RealSocket;
});

test('a scenario reaches nothing beyond this machine', async () => {
  refuseOutsideNetwork();
  await expect(fetch('https://example.com/')).rejects.toThrow(
    'a simulated scenario may not reach example.com'
  );
  expect(() => new WebSocket('wss://example.com/room')).toThrow(
    'a simulated scenario may not reach example.com'
  );
  expect(await (await fetch('data:text/plain,local')).text()).toBe('local');
});
