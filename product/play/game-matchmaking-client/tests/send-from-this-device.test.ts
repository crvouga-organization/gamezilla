import { expect, test } from 'bun:test';
import type {
  MutateResult,
  Mutation,
} from '@platform/sync-engine-shared/mutations-types';
import { sendFromThisDevice } from '@product/game-matchmaking-client/send-from-this-device';
import { resignMultiplayerMutation } from '@product/game-matchmaking-shared/quit-match-mutations';

const LAPTOP = { clientId: 'laptop', token: 'laptop-token' };
const OTHER_DEVICE = {
  clientId: 'phone',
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
