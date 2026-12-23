import { expect, test } from 'bun:test';
import { postMutationBatch } from '@product/app-env-client/sync-api';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SyncApiAuthError } from '@platform/sync-engine-client/sync-http-client';

const RENAME = {
  id: 'write-1',
  name: 'claimUsername',
  args: '{"username":"alice_two"}',
  clientId: 'phone',
  seq: 1,
  createdAt: '2026-12-22T00:00:00.000Z',
  originTraceparent: null,
};

type Identity = { account: string; token: string | null };

function phone(answer: (sent: number) => Response) {
  const { clock, timers } = createHarnessClock();
  const identity: Identity = { account: 'alice', token: 'alice-token' };
  const sent: (string | null)[] = [];
  const upload = () =>
    postMutationBatch({
      config: { getApiUrl: () => 'http://api.test' },
      fetchFn: async (_input, init) => {
        sent.push(new Headers(init?.headers).get('Authorization'));
        return answer(sent.length);
      },
      auth: {
        getAccountId: () => identity.account,
        getDeviceId: () => 'phone',
        getSessionToken: () => identity.token,
      },
      getFreshAuthToken: async () => identity.token,
      userId: 'alice',
      clock,
      timers,
      mutations: [RENAME],
    });
  return { identity, sent, upload };
}

function becomeGuest(identity: Identity) {
  identity.account = 'new-guest';
  identity.token = null;
}

const accepted = () => Response.json({ ok: true });
const ended = () =>
  Response.json({ error: 'auth', reason: 'expired' }, { status: 401 });

test("a person's own changes are sent under their sign-in", async () => {
  const { sent, upload } = phone(accepted);
  await upload();
  expect(sent).toEqual(['Bearer alice-token']);
});

test("a signed-out person's changes are never sent for the guest who follows", async () => {
  const { identity, sent, upload } = phone(accepted);
  becomeGuest(identity);
  await expect(upload()).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(sent).toEqual([]);
});

test('a refused upload is not repeated once the phone belongs to a guest', async () => {
  const { identity, sent, upload } = phone(() => {
    becomeGuest(identity);
    return ended();
  });
  await expect(upload()).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(sent).toEqual(['Bearer alice-token']);
});
