import { expect, test } from 'bun:test';
import { sendDeviceMutation } from '@product/test-world-harness/webview-mutations';

test('polling uses the original ticket until the device settles the command', async () => {
  const tickets: string[] = [];
  let sends = 0;
  const poll = await sendDeviceMutation(
    {
      send: async (name, args) => {
        sends += 1;
        expect(name).toBe('choose');
        expect(args).toEqual({ side: 'white' });
        return 'pending-1';
      },
      verdict: async (ticket) => {
        tickets.push(ticket);
        return tickets.length === 1
          ? null
          : { result: { ok: true, mutationId: 'saved-1' } };
      },
    },
    'choose',
    { side: 'white' }
  );
  expect(await poll()).toBeNull();
  expect(await poll()).toEqual({ ok: true, mutationId: 'saved-1' });
  expect(tickets).toEqual(['pending-1', 'pending-1']);
  expect(sends).toBe(1);
});

test('device errors terminate the wait and preserve the original message', async () => {
  const poll = await sendDeviceMutation(
    {
      send: async () => 'pending-2',
      verdict: async () => ({ error: 'device unavailable' }),
    },
    'choose',
    {}
  );
  await expect(poll()).rejects.toThrow('device unavailable');
});
