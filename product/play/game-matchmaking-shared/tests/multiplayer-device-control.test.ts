import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import {
  eraseMultiplayer,
  withdrawMultiplayer,
} from '@product/game-matchmaking-shared/account-privacy';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import {
  claimOrVerifyStandaloneDeviceControl,
  hashControlToken,
  takeMultiplayerDeviceControlMutation,
} from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  acceptMultiplayerRematchMutation,
  declineMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from '@product/game-matchmaking-shared/multiplayer-rematch';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { settleMultiplayerClockMutation } from '@product/game-matchmaking-shared/settle-multiplayer-clock-mutation';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import {
  CURRENT_CONTROL,
  deviceControlFixture,
  OLD_CONTROL,
} from './device-control-fixture';

const MOVE = {
  spaceId: 'own-space',
  gameId: 'four-people',
  requestId: 'move',
  revision: 0,
  uci: 'step',
};
const REFUSED = 'Use this device before changing the game.';

test('a delayed old-token move is rejected after transfer; current proof succeeds and its receipt survives another transfer', async () => {
  const f = await deviceControlFixture();
  try {
    const delayed = { ...MOVE, spaceControl: { ...OLD_CONTROL } };
    f.transfer();
    await expect(f.run(playMultiplayerMoveMutation, delayed)).rejects.toThrow(
      REFUSED
    );
    await expect(f.run(playMultiplayerMoveMutation, MOVE)).rejects.toThrow(
      REFUSED
    );
    expect((await f.game())?.revision).toBe(0);
    const accepted = { ...MOVE, spaceControl: CURRENT_CONTROL };
    await f.run(playMultiplayerMoveMutation, accepted);
    expect((await f.game())?.revision).toBe(1);
    f.transfer({ clientId: 'phone', token: 'third' });
    const reads = f.reads.length;
    await f.run(playMultiplayerMoveMutation, accepted);
    expect((await f.game())?.revision).toBe(1);
    expect(f.reads.length).toBe(reads);
    expect(f.reads.every((topic) => topic === 'space:own-space')).toBe(true);
    await expect(
      f.run(playMultiplayerMoveMutation, {
        ...delayed,
        requestId: 'old-token-after-returning-to-phone',
      })
    ).rejects.toThrow(REFUSED);
  } finally {
    await f.db.disconnect();
  }
});

test('clock settlement remains available without controller proof', async () => {
  const f = await deviceControlFixture();
  try {
    f.transfer();
    await f.run(settleMultiplayerClockMutation, MOVE);
    expect((await f.game())?.outcome).toBe('ongoing');
    expect(f.reads).toEqual([]);
  } finally {
    await f.db.disconnect();
  }
});

test('only a new timed move appends to the saved turn history', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(sql`UPDATE chess_multiplayer_games
      SET revision = 4, fen = 'four-seat-reference:4', pgn = '4'
      WHERE id = ${MOVE.gameId}`);
    const move = { ...MOVE, spaceControl: OLD_CONTROL, revision: 4 };
    await f.run(playMultiplayerMoveMutation, move);
    await f.run(playMultiplayerMoveMutation, move);
    await f.run(settleMultiplayerClockMutation, {
      ...MOVE,
      requestId: 'settle',
    });
    expect(
      await f.db.query(sql<{ turn_times: string }>`
        SELECT turn_times FROM chess_multiplayer_games WHERE id = ${MOVE.gameId}
      `)
    ).toEqual([{ turn_times: '5,white,0,182000;' }]);
  } finally {
    await f.db.disconnect();
  }
});

test('old search requests are fenced and successful search receipts replay after transfer', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'aborted'`);
    const args = {
      spaceId: 'own-space',
      requestId: 'find',
      timeControl: 'four-seat-reference/5+0',
      spaceControl: OLD_CONTROL,
    };
    f.transfer();
    await expect(f.run(findOpponentMutation, args)).rejects.toThrow(REFUSED);
    await f.run(findOpponentMutation, {
      ...args,
      spaceControl: CURRENT_CONTROL,
    });
    f.transfer({ clientId: 'phone', token: 'third' });
    await f.run(findOpponentMutation, {
      ...args,
      spaceControl: CURRENT_CONTROL,
    });
    expect(
      await f.db.query(
        sql<{
          id: string;
        }>`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`
      )
    ).toHaveLength(1);
  } finally {
    await f.db.disconnect();
  }
});

test('search cancellation checks the owning space, rejects missing/stale proof and replays accepted receipts', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(sql`INSERT INTO matchmaking_waiting (id, owner_id, formulas, joined_at)
      VALUES ('search', ${f.env.actorId}, '[]', ${f.env.now().getTime()})`);
    await f.db.run(sql`INSERT INTO matchmaking_owners (id, current_id, available)
      VALUES (${f.env.actorId}, 'search', ${true})`);
    const args = { requestId: 'stop', searchId: 'search' };
    f.transfer();
    await expect(f.run(stopFindingOpponentMutation, args)).rejects.toThrow(
      REFUSED
    );
    await expect(
      f.run(stopFindingOpponentMutation, {
        ...args,
        spaceId: 'own-space',
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(stopFindingOpponentMutation, {
        ...args,
        spaceId: 'other-space',
        spaceControl: CURRENT_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    const accepted = {
      ...args,
      spaceId: 'own-space',
      spaceControl: CURRENT_CONTROL,
    };
    await f.run(stopFindingOpponentMutation, accepted);
    f.transfer({ clientId: 'phone', token: 'third' });
    await f.run(stopFindingOpponentMutation, accepted);
    expect(
      await f.db.query(
        sql<{
          id: string;
        }>`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`
      )
    ).toEqual([]);
  } finally {
    await f.db.disconnect();
  }
});

test('rematch answers reject stale proof and proof from another account space', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = 'white', rematch_offer_by = 'bob'`
    );
    const args = { ...MOVE, spaceControl: OLD_CONTROL };
    f.transfer();
    await expect(
      f.run(declineMultiplayerRematchMutation, args)
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(declineMultiplayerRematchMutation, {
        ...args,
        spaceId: 'other-space',
        spaceControl: CURRENT_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    expect((await f.game())?.rematch_offer_by).toBe('bob');
    await f.run(declineMultiplayerRematchMutation, {
      ...args,
      spaceControl: CURRENT_CONTROL,
    });
    expect((await f.game())?.rematch_offer_by).toBe('');
    expect((await f.game())?.revision).toBe(1);
  } finally {
    await f.db.disconnect();
  }
});

test('a rematch offer advances the finished game revision for room delivery', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = 'white', revision = 28`
    );
    await f.db.run(
      sql`INSERT INTO chess_multiplayer_players (id, owner_id, game_id) VALUES ('p2','bob','four-people'), ('p3','carol','four-people'), ('p4','dave','four-people')`
    );
    await f.run(offerMultiplayerRematchMutation, {
      ...MOVE,
      spaceControl: OLD_CONTROL,
    });
    expect((await f.game())?.revision).toBe(29);
  } finally {
    await f.db.disconnect();
  }
});

async function finishedFourPersonGame() {
  const f = await deviceControlFixture();
  await f.db.run(
    sql`UPDATE chess_multiplayer_games SET outcome = 'white', revision = 28`
  );
  await f.db.run(
    sql`INSERT INTO chess_multiplayer_players (id, owner_id, game_id) VALUES ('p2','bob','four-people'), ('p3','carol','four-people'), ('p4','dave','four-people')`
  );
  return {
    ...f,
    block: (blocker: string, blocked: string) =>
      f.db.run(
        sql`INSERT INTO friends_blocks (id, blocker_id, blocked_id) VALUES (${`${blocker}:${blocked}`}, ${blocker}, ${blocked})`
      ),
  };
}

// regression: rematch-after-block
test('nobody can offer a rematch to someone who has blocked them', async () => {
  const f = await finishedFourPersonGame();
  try {
    await f.block('bob', f.env.actorId);
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        ...MOVE,
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow('The multiplayer rematch offer has ended.');
    expect((await f.game())?.rematch_offer_by).toBeNull();
  } finally {
    await f.db.disconnect();
  }
});

test('a rematch offered before a block can no longer be accepted, only declined', async () => {
  const f = await finishedFourPersonGame();
  try {
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET rematch_offer_by = 'bob'`
    );
    await f.block('bob', f.env.actorId);
    const answer = { ...MOVE, spaceControl: OLD_CONTROL };
    await expect(
      f.run(acceptMultiplayerRematchMutation, answer)
    ).rejects.toThrow('The multiplayer rematch offer has ended.');
    await f.run(declineMultiplayerRematchMutation, {
      ...answer,
      requestId: 'decline-after-block',
    });
    expect((await f.game())?.rematch_offer_by).toBe('');
  } finally {
    await f.db.disconnect();
  }
});

type StandaloneControlRow = {
  owner_id: string | null;
  client_id: string | null;
  token_hash: string | null;
  epoch: number;
  deleted_at: string | null;
};

async function readStandaloneControl(
  f: Awaited<ReturnType<typeof deviceControlFixture>>
) {
  const rows = await f.db.query(sql<StandaloneControlRow>`
    SELECT chess_multiplayer_device_control.owner_id,
      chess_multiplayer_device_control.client_id,
      chess_multiplayer_device_control.token_hash,
      chess_multiplayer_device_control.epoch,
      chess_multiplayer_device_control.deleted_at
    FROM chess_multiplayer_device_control`);
  return rows[0];
}

test('hashControlToken returns deterministic lowercase 64-char SHA-256 hex', async () => {
  const hello = await hashControlToken('hello');
  expect(hello).toBe(
    '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
  );
  expect(hello).toMatch(/^[0-9a-f]{64}$/);
  expect(await hashControlToken('hello')).toBe(hello);
  expect(await hashControlToken('world')).not.toBe(hello);
  await expect(hashControlToken('')).rejects.toThrow();
});

function withoutServerNow(
  env: Awaited<ReturnType<typeof deviceControlFixture>>['env']
) {
  const { serverNow: _serverNow, ...clientEnv } = env;
  return clientEnv;
}

test('claimOrVerifyStandaloneDeviceControl claims once at epoch 1 and refuses mismatches or deleted rows', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.transaction((tx) =>
      claimOrVerifyStandaloneDeviceControl(
        { tx, env: withoutServerNow(f.env) },
        OLD_CONTROL
      )
    );
    expect(await readStandaloneControl(f)).toBeUndefined();
    await expect(
      f.db.transaction((tx) =>
        claimOrVerifyStandaloneDeviceControl(
          { tx, env: f.env },
          { clientId: '', token: 't' }
        )
      )
    ).rejects.toThrow(REFUSED);
    await f.db.transaction((tx) =>
      claimOrVerifyStandaloneDeviceControl({ tx, env: f.env }, OLD_CONTROL)
    );
    await f.db.transaction((tx) =>
      claimOrVerifyStandaloneDeviceControl({ tx, env: f.env }, OLD_CONTROL)
    );
    const claimed = await readStandaloneControl(f);
    expect(claimed).toMatchObject({
      owner_id: f.env.actorId,
      client_id: OLD_CONTROL.clientId,
      token_hash: await hashControlToken(OLD_CONTROL.token),
      epoch: 1,
      deleted_at: null,
    });
    expect(claimed?.token_hash).not.toBe(OLD_CONTROL.token);
    for (const wrong of [
      { ...OLD_CONTROL, clientId: 'tablet' },
      { ...OLD_CONTROL, token: 'wrong' },
    ]) {
      await expect(
        f.db.transaction((tx) =>
          claimOrVerifyStandaloneDeviceControl({ tx, env: f.env }, wrong)
        )
      ).rejects.toThrow(REFUSED);
    }
    await f.db.run(sql`
      UPDATE chess_multiplayer_device_control
      SET deleted_at = '2026-12-31T00:00:00.000Z'
      WHERE chess_multiplayer_device_control.owner_id = ${f.env.actorId}`);
    await expect(
      f.db.transaction((tx) =>
        claimOrVerifyStandaloneDeviceControl({ tx, env: f.env }, OLD_CONTROL)
      )
    ).rejects.toThrow(REFUSED);
  } finally {
    await f.db.disconnect();
  }
});

test('takeMultiplayerDeviceControl rotates control with monotonic CAS and rejects invalid or stale claims', async () => {
  for (const bad of [
    { clientId: '', token: 't1' },
    { clientId: 'c1', token: '' },
    { clientId: 'c1', token: 't1', expectedToken: '' },
  ]) {
    const parsed =
      await takeMultiplayerDeviceControlMutation.args['~standard'].validate(
        bad
      );
    expect('issues' in parsed).toBe(true);
  }
  const f = await deviceControlFixture();
  try {
    await f.db.transaction((tx) =>
      takeMultiplayerDeviceControlMutation.run(
        { tx, env: withoutServerNow(f.env) },
        OLD_CONTROL
      )
    );
    expect(await readStandaloneControl(f)).toBeUndefined();
    await expect(
      f.run(takeMultiplayerDeviceControlMutation, {
        ...CURRENT_CONTROL,
        expectedToken: 'missing',
      })
    ).rejects.toThrow(REFUSED);
    await f.run(takeMultiplayerDeviceControlMutation, OLD_CONTROL);
    const first = await readStandaloneControl(f);
    expect(first).toMatchObject({
      client_id: OLD_CONTROL.clientId,
      token_hash: await hashControlToken(OLD_CONTROL.token),
      epoch: 1,
    });
    expect(first?.token_hash).not.toBe(OLD_CONTROL.token);
    await expect(
      f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL)
    ).rejects.toThrow(REFUSED);
    await f.run(takeMultiplayerDeviceControlMutation, {
      ...CURRENT_CONTROL,
      expectedToken: OLD_CONTROL.token,
    });
    const second = await readStandaloneControl(f);
    expect(second).toMatchObject({
      client_id: CURRENT_CONTROL.clientId,
      token_hash: await hashControlToken(CURRENT_CONTROL.token),
      epoch: 2,
    });
    expect(second?.token_hash).not.toBe(CURRENT_CONTROL.token);
    await expect(
      f.run(takeMultiplayerDeviceControlMutation, {
        clientId: 'laptop',
        token: 'third',
        expectedToken: OLD_CONTROL.token,
      })
    ).rejects.toThrow(REFUSED);
  } finally {
    await f.db.disconnect();
  }
});

test('withdraw and erase soft-delete and scrub chess_multiplayer_device_control', async () => {
  const f = await deviceControlFixture();
  try {
    await f.run(takeMultiplayerDeviceControlMutation, OLD_CONTROL);
    await f.db.transaction((tx) =>
      withdrawMultiplayer({ tx, env: f.env }, async () => f.env.turnGames)
    );
    expect((await readStandaloneControl(f))?.deleted_at).not.toBeNull();
    await expect(
      f.run(takeMultiplayerDeviceControlMutation, {
        ...CURRENT_CONTROL,
        expectedToken: OLD_CONTROL.token,
      })
    ).rejects.toThrow(REFUSED);
    await f.db.transaction((tx) => eraseMultiplayer({ tx, env: f.env }));
    expect(await readStandaloneControl(f)).toMatchObject({
      owner_id: null,
      client_id: null,
      token_hash: null,
      epoch: 0,
    });
  } finally {
    await f.db.disconnect();
  }
});
