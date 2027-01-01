import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { MutationUploadRow } from '@platform/sync-engine-client/mutation-upload-queue';
import { SyncApiAuthError } from '@platform/sync-engine-client/sync-http-client';
import { postMutationBatch } from '@product/app-env-client/sync-api';
import { RESERVE_OPPONENT_SEARCH } from '@product/app-root-shared/live-requests';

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

function phone(
  answer: (sent: number) => Response,
  socket?: () => Response | null,
  supportsLiveRequest?: (name: string) => boolean
) {
  const { clock, timers } = createHarnessClock();
  const identity: Identity = { account: 'alice', token: 'alice-token' };
  const sent: (string | null)[] = [];
  const upload = (mutations: readonly MutationUploadRow[] = [RENAME]) =>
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
      supportsLiveRequest,
      getMux: () =>
        socket === undefined
          ? undefined
          : {
              isEnabled: () => true,
              syncHttp: async () => socket(),
              syncRequest: async () => {
                throw new Error('Unexpected direct request');
              },
              rebindAuth: () => false,
              sendObs: () => false,
              onAuthRevoked: () => () => {},
              onObsFull: () => () => {},
            },
      userId: 'alice',
      clock,
      timers,
      mutations,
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

test('an account switch while resolving the token keeps an old upload off the new socket', async () => {
  let frames = 0;
  const { identity, sent, upload } = phone(accepted, () => {
    frames += 1;
    return accepted();
  });
  const pending = upload();
  identity.account = 'bob';
  identity.token = 'bob-token';
  await expect(pending).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(frames).toBe(0);
  expect(sent).toEqual([]);
});

test('the owner can upload over the socket, but fallback checks ownership again', async () => {
  let frames = 0;
  const { identity, sent, upload } = phone(accepted, () => {
    frames += 1;
    if (frames === 1) return accepted();
    becomeGuest(identity);
    return null;
  });
  await upload();
  await expect(upload()).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(frames).toBe(2);
  expect(sent).toEqual([]);
});

test('an upload cannot start with a different account token even if the owner returns', async () => {
  const { identity, sent, upload } = phone(accepted);
  identity.account = 'bob';
  identity.token = 'bob-token';
  const pending = upload();
  identity.account = 'alice';
  identity.token = 'alice-token';
  await expect(pending).rejects.toBeInstanceOf(SyncApiAuthError);
  expect(sent).toEqual([]);
});

test.each([
  ['preparedOpponentSearch@v1', { phase: 'prepare' }],
  ['preparedOpponentSearch@v1', { phase: 'activate' }],
  ['takeControlAndStopOpponentSearch@v1', { searchId: 'waiting' }],
  ['stopFindingChessOpponent', { searchId: 'waiting', pendingFind: 'start' }],
  ['withdrawPreparedOpponentSearch@v1', { pendingFind: 'start' }],
] as const)(
  '%s uses the capabilities of the link at upload time for %j',
  async (name, args) => {
    let advertised = false;
    let frames = 0;
    const { upload, sent } = phone(
      accepted,
      () => {
        frames++;
        return accepted();
      },
      (request) => advertised && request === RESERVE_OPPONENT_SEARCH
    );
    const mutation = { ...RENAME, name, args: JSON.stringify(args) };
    await upload([mutation]);
    expect(frames).toBe(0);
    expect(sent).toEqual(['Bearer alice-token']);
    advertised = true;
    await upload([mutation]);
    expect(frames).toBe(1);
    const queued = upload([RENAME, { ...mutation, id: 'write-2', seq: 2 }]);
    advertised = false;
    await queued;
    expect(frames).toBe(1);
    expect(sent).toEqual(['Bearer alice-token', 'Bearer alice-token']);
  }
);

test('a hub without live requests still receives ordinary device control and renewals', async () => {
  let frames = 0;
  const { upload, sent } = phone(accepted, () => {
    frames++;
    return accepted();
  });
  for (const name of ['takeMultiplayerDeviceControl', 'renewOpponentSearch'])
    await upload([{ ...RENAME, name }]);
  expect(frames).toBe(2);
  expect(sent).toEqual([]);
});
