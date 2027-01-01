import { expect, test } from 'bun:test';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import {
  hashControlToken,
  takeMultiplayerDeviceControlMutation,
} from '@product/game-matchmaking-shared/multiplayer-device-control';
import { readStandaloneSeatControls } from '@product/game-matchmaking-shared/standalone-seat-controls';
import {
  CURRENT_CONTROL,
  deviceControlFixture,
} from './device-control-fixture';

const LAPTOP = { clientId: 'laptop', token: 'third' };

test('a missing room retry reads the new controller after takeover and scopes the read to its roster', async () => {
  const f = await deviceControlFixture();
  const read = () =>
    f.db.transaction(async (tx) => {
      const scoped = attachRequestReadScope(tx);
      const owners = [f.env.actorId];
      const prefetched = readStandaloneSeatControls(scoped, owners, 'retry');
      expect(
        await readStandaloneSeatControls(scoped, ['nobody'], 'retry')
      ).toEqual([]);
      expect(await readStandaloneSeatControls(scoped, owners, 'retry')).toEqual(
        await prefetched
      );
      return prefetched;
    });
  try {
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    expect(await read()).toMatchObject([
      { clientId: CURRENT_CONTROL.clientId, epoch: 1 },
    ]);
    await f.run(takeMultiplayerDeviceControlMutation, {
      ...LAPTOP,
      expectedToken: CURRENT_CONTROL.token,
    });
    expect(await read()).toEqual([
      {
        ownerId: f.env.actorId,
        clientId: LAPTOP.clientId,
        epoch: 2,
        tokenHash: await hashControlToken(LAPTOP.token),
      },
    ]);
  } finally {
    await f.db.disconnect();
  }
});
