import { expect, test } from 'bun:test';
import type {
  MutateResult,
  Mutation,
} from '@platform/sync-engine-shared/mutations-types';
import { sendFromThisDevice } from '@product/game-matchmaking-client/send-from-this-device';
import { preparedOpponentSearchMutation as search } from '@product/game-matchmaking-shared/prepared-opponent-search';
import { resignMultiplayerMutation } from '@product/game-matchmaking-shared/quit-match-mutations';
import { renewOpponentSearchMutation } from '@product/game-matchmaking-shared/search-projection';
import {
  stopFindingOpponentMutation,
  takeControlAndStopOpponentSearchMutation,
  withdrawPreparedOpponentSearchMutation,
} from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';

const LAPTOP = { clientId: 'laptop', token: 'laptop-token' };
const OTHER_DEVICE = {
  rule: 'run',
  message: 'Use this device before changing the game.',
  code: 'MULTIPLAYER_DEVICE_CONTROL_CHANGED',
};

function serverControlledBy(first: string, canTake = true) {
  let controller = first;
  const sent: { readonly name: string; readonly args: unknown }[] = [];
  const client = {
    async mutate<A>(mutation: Mutation<A>, args: A): Promise<MutateResult> {
      sent.push({ name: mutation.name, args });
      const taking = mutation.name === 'takeMultiplayerDeviceControl';
      if (taking && canTake) controller = LAPTOP.clientId;
      return controller === LAPTOP.clientId
        ? { ok: true, mutationId: 'done' }
        : { ok: false, failures: [OTHER_DEVICE] };
    },
  };
  return { client, sent, names: () => sent.map((command) => command.name) };
}

const RESIGN = { gameId: 'game', requestId: 'resign', spaceControl: LAPTOP };
const STOP = { requestId: 'cancel', searchId: 'first', spaceControl: LAPTOP };
const TAKE_AND_STOP = 'takeControlAndStopOpponentSearch@v1';

test.each(['prepare', 'activate'] as const)(
  'a refused %s never sends a separate takeover or retries the search',
  async (phase) => {
    const server = serverControlledBy('phone');
    const args = {
      requestId: 'find',
      phase,
      timeControl: '5+0',
      spaceControl: LAPTOP,
    };
    expect(await sendFromThisDevice(server.client, search, args)).toEqual({
      ok: false,
      failures: [OTHER_DEVICE],
    });
    expect(server.sent).toEqual([{ name: search.name, args }]);
  }
);

// regression: a-second-device-could-not-continue-a-game
test('acting in a game from another device takes control and repeats the command once', async () => {
  const server = serverControlledBy('phone');
  const result = await sendFromThisDevice(
    server.client,
    resignMultiplayerMutation,
    RESIGN
  );
  expect(result.ok).toBe(true);
  expect(server.sent).toEqual([
    { name: 'resignMultiplayer', args: RESIGN },
    { name: 'takeMultiplayerDeviceControl', args: LAPTOP },
    { name: 'resignMultiplayer', args: RESIGN },
  ]);
});

test('the controlling device sends its command once', async () => {
  const server = serverControlledBy('laptop');
  await sendFromThisDevice(server.client, resignMultiplayerMutation, RESIGN);
  expect(server.names()).toEqual(['resignMultiplayer']);
});

test('a game inside a space never takes control by itself', async () => {
  const server = serverControlledBy('phone');
  const result = await sendFromThisDevice(
    server.client,
    resignMultiplayerMutation,
    { ...RESIGN, spaceId: 'friends' }
  );
  expect(result.ok).toBe(false);
  expect(server.names()).toEqual(['resignMultiplayer']);
});

test('a refused takeover reports the first refusal and does not repeat the command', async () => {
  const server = serverControlledBy('phone', false);
  const result = await sendFromThisDevice(
    server.client,
    resignMultiplayerMutation,
    RESIGN
  );
  expect(result).toEqual({ ok: false, failures: [OTHER_DEVICE] });
  expect(server.names()).toEqual([
    'resignMultiplayer',
    'takeMultiplayerDeviceControl',
  ]);
});

test('only a refused confirmed Stop asks to take and stop the original search together', async () => {
  const server = serverControlledBy('laptop');
  await sendFromThisDevice(server.client, stopFindingOpponentMutation, STOP);
  expect(server.names()).toEqual([stopFindingOpponentMutation.name]);

  const refused = serverControlledBy('phone');
  await sendFromThisDevice(refused.client, stopFindingOpponentMutation, STOP);
  expect(refused.sent).toEqual([
    { name: stopFindingOpponentMutation.name, args: STOP },
    { name: TAKE_AND_STOP, args: STOP },
  ]);
});

test('a late refusal keeps the original Stop target and forwards the retry lifetime', async () => {
  const retry = new AbortController();
  const first = Promise.withResolvers<MutateResult>();
  const sent: unknown[] = [];
  const client = {
    async mutate<A>(
      mutation: Mutation<A>,
      args: A,
      signal?: AbortSignal
    ): Promise<MutateResult> {
      sent.push({ name: mutation.name, args: structuredClone(args), signal });
      if (sent.length === 1) return first.promise;
      return { ok: true, mutationId: 'stopped' };
    },
  };
  const original = structuredClone(STOP);
  const done = sendFromThisDevice(
    client,
    stopFindingOpponentMutation,
    original,
    retry.signal
  );
  original.searchId = 'replacement';
  original.spaceControl.token = 'different';
  first.resolve({ ok: false, failures: [OTHER_DEVICE] });
  expect(await done).toEqual({ ok: true, mutationId: 'stopped' });
  expect(sent).toEqual([
    {
      name: stopFindingOpponentMutation.name,
      args: STOP,
      signal: retry.signal,
    },
    { name: TAKE_AND_STOP, args: STOP, signal: retry.signal },
  ]);
});

test('an interrupted Stop never attempts a takeover after the refusal', async () => {
  const retry = new AbortController();
  const server = serverControlledBy('phone');
  const done = sendFromThisDevice(
    server.client,
    stopFindingOpponentMutation,
    STOP,
    retry.signal
  );
  retry.abort();
  expect(await done).toEqual({ ok: false, failures: [OTHER_DEVICE] });
  expect(server.names()).toEqual([stopFindingOpponentMutation.name]);
});

test.each(['CHESS_NO_SEARCH', 'RETRY_WITHDRAWN'])(
  'a targeted Stop returns %s without a generic takeover or another Stop',
  async (code) => {
    const sent: string[] = [];
    const failure = { ...OTHER_DEVICE, code };
    const result = await sendFromThisDevice(
      {
        async mutate(mutation) {
          sent.push(mutation.name);
          return {
            ok: false,
            failures: [sent.length === 1 ? OTHER_DEVICE : failure],
          };
        },
      },
      stopFindingOpponentMutation,
      STOP
    );
    expect(result).toEqual({ ok: false, failures: [failure] });
    expect(sent).toEqual([stopFindingOpponentMutation.name, TAKE_AND_STOP]);
  }
);

test('a refused targeted Stop cannot trigger a generic takeover', async () => {
  const server = serverControlledBy('phone');
  await sendFromThisDevice(
    server.client,
    takeControlAndStopOpponentSearchMutation,
    STOP
  );
  expect(server.names()).toEqual([TAKE_AND_STOP]);
});

test('space cancellation, pending withdrawal and background renewal cannot take control', async () => {
  const server = serverControlledBy('phone');
  const ineligible = [
    { ...STOP, spaceId: 'friends' },
    { ...STOP, pendingFind: 'pending' },
    { ...STOP, spaceControl: undefined },
    { ...STOP, spaceControl: { ...LAPTOP, expectedToken: 'foreign' } },
    { ...STOP, searchId: '' },
  ];
  for (const args of ineligible) {
    const result = await sendFromThisDevice(
      server.client,
      stopFindingOpponentMutation,
      args
    );
    expect(result).toEqual({ ok: false, failures: [OTHER_DEVICE] });
  }
  await sendFromThisDevice(server.client, renewOpponentSearchMutation, {
    searchId: STOP.searchId,
    spaceControl: LAPTOP,
  });
  await sendFromThisDevice(
    server.client,
    withdrawPreparedOpponentSearchMutation,
    {
      ...STOP,
      pendingFind: 'pending',
    }
  );
  expect(server.names()).toEqual([
    ...ineligible.map(() => stopFindingOpponentMutation.name),
    renewOpponentSearchMutation.name,
    withdrawPreparedOpponentSearchMutation.name,
  ]);
});
