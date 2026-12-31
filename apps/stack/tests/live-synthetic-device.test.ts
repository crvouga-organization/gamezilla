import { expect, test } from 'bun:test';
import { markLiveDeviceSynthetic } from '@apps/stack/live-synthetic-device';

const DEVICE = 'device-1';
const GUEST = 'guest-1';

type Asked = { readonly path: string; readonly device: string | null };

async function markQuietGuest(
  storedAfterPolls: number
): Promise<readonly Asked[]> {
  const asked: Asked[] = [];
  const bound = new Set<string>();
  let polls = 0;
  let nowMs = 0;
  await markLiveDeviceSynthetic({
    apiOrigin: 'https://api.example.org',
    token: 'monitor',
    timeoutMs: 1_000,
    now: () => nowMs,
    sleep: async (ms) => {
      polls += 1;
      nowMs += ms;
    },
    evaluate: async (script) => {
      if (polls < storedAfterPolls) return null;
      return script.includes('deviceId') ? DEVICE : GUEST;
    },
    http: {
      fetch: async (input, init) => {
        const { pathname } = new URL(String(input));
        const device = new Headers(init?.headers).get('x-anon-id');
        asked.push({ path: pathname, device });
        if (pathname.endsWith('/anon/ensure')) {
          bound.add(String(device));
          return Response.json(JSON.parse(String(init?.body)));
        }
        return new Response(null, {
          status: bound.has(String(device)) ? 200 : 409,
        });
      },
    },
  });
  return asked;
}

// regression: health-waited-for-an-account-a-quiet-guest-never-asks-for
test('a guest who has asked the server for nothing is introduced and marked', async () => {
  const introducedThenMarked = [
    { path: '/api/identity/anon/ensure', device: DEVICE },
    { path: '/api/identity/anon/synthetic', device: DEVICE },
  ];
  expect(await markQuietGuest(0)).toEqual(introducedThenMarked);
  expect(await markQuietGuest(3)).toEqual(introducedThenMarked);
});

test('a page that never names its guest fails after the wait', async () => {
  await expect(markQuietGuest(100)).rejects.toThrow('was not bound within');
});
