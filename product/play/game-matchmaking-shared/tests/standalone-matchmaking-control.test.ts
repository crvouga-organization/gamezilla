import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import {
  hashControlToken,
  takeMultiplayerDeviceControlMutation,
} from '@product/game-matchmaking-shared/multiplayer-device-control';
import {
  declineMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from '@product/game-matchmaking-shared/multiplayer-rematch';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { resignMultiplayerMutation } from '@product/game-matchmaking-shared/quit-match-mutations';
import { renewOpponentSearchMutation } from '@product/game-matchmaking-shared/search-projection';
import { SeatControlChanged } from '@product/game-matchmaking-shared/simulation-execution';
import { readStandaloneSeatControls } from '@product/game-matchmaking-shared/standalone-seat-controls';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import {
  CURRENT_CONTROL,
  deviceControlFixture,
  OLD_CONTROL,
} from './device-control-fixture';
import { emptyMatchRooms } from './empty-match-rooms';

const MOVE = {
  gameId: 'four-people',
  requestId: 'move',
  revision: 0,
  uci: 'step',
};
const REFUSED = 'Use this device before changing the game.';
const LAPTOP = { clientId: 'laptop', token: 'third' };

type Fixture = Awaited<ReturnType<typeof deviceControlFixture>>;

async function readSeatControlOutbox(f: Fixture) {
  return f.db.query(
    sql<{
      readonly id: string;
      readonly type: string;
      readonly payload: string;
    }>`SELECT id, type, payload FROM outbox_events
      WHERE type = ${SeatControlChanged.type}
      ORDER BY id`
  );
}

async function readControlRow(f: Fixture) {
  const rows = await f.db.query(
    sql<{ readonly owner_id: string | null }>`
      SELECT owner_id FROM chess_multiplayer_device_control`
  );
  return rows[0];
}

async function readStandaloneSearchId(f: Fixture): Promise<string> {
  const rows = await f.db.query(
    sql<{
      readonly search_id: string;
      readonly space_id: string | null;
    }>`SELECT search_id, space_id FROM chess_opponent_searches
      WHERE owner_id = ${f.env.actorId}`
  );
  expect(rows[0]?.space_id).toBeNull();
  return rows[0]?.search_id ?? '';
}

test('mode-confusion attacks on renewOpponentSearch and stopFindingChessOpponent are refused', async () => {
  const f = await deviceControlFixture();
  try {
    const now = present(f.env.serverNow, 'serverNow')().getTime();
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    await f.db.run(sql`INSERT INTO chess_opponent_searches
      (id, owner_id, search_id, space_id, standing, lease_until_ms)
      VALUES (${f.env.actorId}, ${f.env.actorId}, 'standalone-search', ${null}, 'waiting', ${now + 30_000})`);
    await expect(
      f.run(renewOpponentSearchMutation, {
        searchId: 'standalone-search',
        spaceId: 'own-space',
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(stopFindingOpponentMutation, {
        requestId: 'stop-forged-space',
        searchId: 'standalone-search',
        spaceId: 'own-space',
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await f.run(renewOpponentSearchMutation, {
      searchId: 'standalone-search',
      spaceControl: CURRENT_CONTROL,
    });
    await f.db.run(sql`UPDATE chess_opponent_searches
      SET space_id = 'own-space', search_id = 'space-search'
      WHERE owner_id = ${f.env.actorId}`);
    for (const args of [
      { searchId: 'space-search', spaceControl: CURRENT_CONTROL },
      {
        searchId: 'space-search',
        spaceId: 'other-space',
        spaceControl: OLD_CONTROL,
      },
    ]) {
      await expect(f.run(renewOpponentSearchMutation, args)).rejects.toThrow(
        REFUSED
      );
      await expect(
        f.run(stopFindingOpponentMutation, {
          ...args,
          requestId: `stop-${args.spaceId ?? 'none'}`,
        })
      ).rejects.toThrow(REFUSED);
    }
  } finally {
    await f.db.disconnect();
  }
});

test('standalone find requires control proof, fences delayed search commands, and replays receipts', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'aborted'`);
    const tab1Find = {
      requestId: 'tab1-find',
      timeControl: 'four-seat-reference/5+0',
      spaceControl: OLD_CONTROL,
    };
    await expect(
      f.run(findOpponentMutation, {
        requestId: 'missing-control',
        timeControl: 'four-seat-reference/5+0',
      })
    ).rejects.toThrow(REFUSED);
    expect(await readControlRow(f)).toBeUndefined();
    await f.run(findOpponentMutation, tab1Find);
    const searchId = await readStandaloneSearchId(f);
    await f.run(takeMultiplayerDeviceControlMutation, {
      ...CURRENT_CONTROL,
      expectedToken: OLD_CONTROL.token,
    });
    expect(await readSeatControlOutbox(f)).toEqual([]);
    await f.run(findOpponentMutation, tab1Find);
    await expect(
      f.run(takeMultiplayerDeviceControlMutation, {
        ...LAPTOP,
        expectedToken: OLD_CONTROL.token,
      })
    ).rejects.toThrow(REFUSED);
    const tab2Hash = await hashControlToken(CURRENT_CONTROL.token);
    await expect(
      f.run(renewOpponentSearchMutation, {
        searchId,
        spaceControl: { clientId: CURRENT_CONTROL.clientId, token: tab2Hash },
      })
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(renewOpponentSearchMutation, {
        searchId,
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(stopFindingOpponentMutation, {
        requestId: 'tab1-stop',
        searchId,
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await f.run(stopFindingOpponentMutation, {
      requestId: 'tab2-stop',
      searchId,
      spaceControl: CURRENT_CONTROL,
    });
  } finally {
    await f.db.disconnect();
  }
});

test('ongoing match takeover emits SeatControlChanged, fences stale moves/rematches, and blocks tokenHash replay', async () => {
  const f = await deviceControlFixture();
  try {
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    const tab2Move = {
      ...MOVE,
      requestId: 'tab2-move',
      spaceControl: CURRENT_CONTROL,
    };
    await f.run(playMultiplayerMoveMutation, tab2Move);
    expect((await f.game())?.revision).toBe(1);
    await f.run(takeMultiplayerDeviceControlMutation, {
      ...LAPTOP,
      expectedToken: CURRENT_CONTROL.token,
    });
    const laptopHash = await hashControlToken(LAPTOP.token);
    await expectTakeover(f, laptopHash);
    await f.run(playMultiplayerMoveMutation, tab2Move);
    await expect(
      f.run(playMultiplayerMoveMutation, {
        ...tab2Move,
        requestId: 'tab2-late-move',
        revision: 1,
      })
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(playMultiplayerMoveMutation, {
        ...tab2Move,
        requestId: 'hash-replay-move',
        revision: 1,
        spaceControl: { clientId: LAPTOP.clientId, token: laptopHash },
      })
    ).rejects.toThrow(REFUSED);
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = 'white', rematch_offer_by = 'bob'`
    );
    await expect(
      f.run(declineMultiplayerRematchMutation, {
        gameId: MOVE.gameId,
        requestId: 'tab2-rematch',
        spaceControl: CURRENT_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    expect(
      await f.db.transaction((tx) =>
        readStandaloneSeatControls(tx, [f.env.actorId])
      )
    ).toEqual([
      {
        ownerId: f.env.actorId,
        clientId: LAPTOP.clientId,
        tokenHash: laptopHash,
        epoch: 2,
      },
    ]);
  } finally {
    await f.db.disconnect();
  }
});

test('standalone mutations refuse non-seated actors without a space', async () => {
  const f = await deviceControlFixture();
  try {
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    const outsiderEnv = {
      ...f.env,
      actorId: 'outsider',
      accountId: 'outsider',
    };
    await expect(
      f.db.transaction((tx) =>
        playMultiplayerMoveMutation.run(
          { tx, env: outsiderEnv },
          { ...MOVE, requestId: 'outsider-move', spaceControl: CURRENT_CONTROL }
        )
      )
    ).rejects.toThrow('No multiplayer game is available to you.');
    await expect(
      f.db.transaction((tx) =>
        resignMultiplayerMutation.run(
          { tx, env: outsiderEnv },
          {
            gameId: MOVE.gameId,
            requestId: 'outsider-resign',
            spaceControl: CURRENT_CONTROL,
          }
        )
      )
    ).rejects.toThrow('No multiplayer game is available to you.');
  } finally {
    await f.db.disconnect();
  }
});

test('mid-match space promotion stays fenced by chess_multiplayer_device_control and blocks enforce on standalone rematch', async () => {
  const f = await deviceControlFixture();
  try {
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    await expect(
      f.run(playMultiplayerMoveMutation, {
        ...MOVE,
        requestId: 'no-proof-after-promotion',
      })
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(playMultiplayerMoveMutation, {
        ...MOVE,
        requestId: 'old-proof-after-promotion',
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await f.db.run(sql`INSERT INTO chess_opponent_searches
      (id, owner_id, search_id, space_id, standing, lease_until_ms)
      VALUES (${f.env.actorId}, ${f.env.actorId}, 'standalone-mid-match', ${null}, 'waiting', ${present(f.env.serverNow, 'serverNow')().getTime() + 30_000})`);
    await expect(
      f.run(stopFindingOpponentMutation, {
        requestId: 'stop-via-promoted-space',
        searchId: 'standalone-mid-match',
        spaceId: 'own-space',
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await expect(
      f.run(stopFindingOpponentMutation, {
        requestId: 'stop-without-proof-after-promotion',
        searchId: 'standalone-mid-match',
      })
    ).rejects.toThrow(REFUSED);
    await f.db.run(
      sql`UPDATE chess_multiplayer_games SET outcome = 'white', revision = 28`
    );
    await f.db.run(
      sql`INSERT INTO chess_multiplayer_players (id, owner_id, game_id) VALUES ('p2','bob','four-people'), ('p3','carol','four-people'), ('p4','dave','four-people')`
    );
    await f.db.run(
      sql`INSERT INTO friends_blocks (id, blocker_id, blocked_id) VALUES ('blk', 'bob', ${f.env.actorId})`
    );
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        gameId: MOVE.gameId,
        requestId: 'blocked-standalone-rematch',
        spaceControl: CURRENT_CONTROL,
      })
    ).rejects.toThrow('The multiplayer rematch offer has ended.');
    await expect(
      f.run(offerMultiplayerRematchMutation, {
        gameId: MOVE.gameId,
        requestId: 'unproven-standalone-rematch',
      })
    ).rejects.toThrow(REFUSED);
  } finally {
    await f.db.disconnect();
  }
});

test('cached pre-PR3 space-bound client paired against new standalone client plays cleanly without error or data loss', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(sql`INSERT INTO chess_multiplayer_players
      (id, owner_id, game_id) VALUES ('bob-player', 'bob', 'four-people')`);
    await f.db.run(sql`UPDATE chess_multiplayer_games
      SET black_id = 'bob', red_id = ${f.env.actorId}, blue_id = 'bob'
      WHERE id = 'four-people'`);
    const { bobReads, bobMove } = cachedPlayer(f);
    await f.run(takeMultiplayerDeviceControlMutation, CURRENT_CONTROL);
    await f.run(playMultiplayerMoveMutation, {
      ...MOVE,
      requestId: 'alice-standalone-1',
      spaceControl: CURRENT_CONTROL,
    });
    expect((await f.game())?.revision).toBe(1);
    await bobMove('bob-cached-2', 1);
    expect((await f.game())?.revision).toBe(2);
    expect(bobReads).toContain('space:other-space');
    await f.run(playMultiplayerMoveMutation, {
      ...MOVE,
      requestId: 'alice-standalone-3',
      revision: 2,
      spaceControl: CURRENT_CONTROL,
    });
    expect((await f.game())?.revision).toBe(3);
    await bobMove('bob-cached-4', 3);
    expect((await f.game())?.revision).toBe(4);
    await expect(
      f.run(playMultiplayerMoveMutation, {
        ...MOVE,
        requestId: 'alice-wrong-proof',
        revision: 4,
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    await f.run(playMultiplayerMoveMutation, {
      ...MOVE,
      requestId: 'alice-standalone-5',
      revision: 4,
      spaceControl: CURRENT_CONTROL,
    });
    expect((await f.game())?.revision).toBe(5);
  } finally {
    await f.db.disconnect();
  }
});

// regression: a-second-device-could-not-search
test('a second device can search once nothing is running, and the first one can search again later', async () => {
  const f = await deviceControlFixture();
  try {
    await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'aborted'`);
    for (const [turn, control] of [
      OLD_CONTROL,
      CURRENT_CONTROL,
      OLD_CONTROL,
    ].entries()) {
      await f.run(findOpponentMutation, {
        requestId: `find-${String(turn)}`,
        timeControl: 'four-seat-reference/5+0',
        spaceControl: control,
      });
      await f.run(stopFindingOpponentMutation, {
        requestId: `stop-${String(turn)}`,
        searchId: await readStandaloneSearchId(f),
        spaceControl: control,
      });
    }
  } finally {
    await f.db.disconnect();
  }
});

test('a second device cannot take over by searching while a search or a game is running', async () => {
  const f = await deviceControlFixture();
  const find = (requestId: string, spaceControl: typeof OLD_CONTROL) =>
    f.run(findOpponentMutation, {
      requestId,
      timeControl: 'four-seat-reference/5+0',
      spaceControl,
    });
  try {
    await f.run(takeMultiplayerDeviceControlMutation, OLD_CONTROL);
    await expect(find('during-game', CURRENT_CONTROL)).rejects.toThrow();
    await f.run(playMultiplayerMoveMutation, {
      ...MOVE,
      spaceControl: OLD_CONTROL,
    });
    await f.db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'aborted'`);
    await find('first', OLD_CONTROL);
    await expect(find('during-search', CURRENT_CONTROL)).rejects.toThrow();
    await f.run(stopFindingOpponentMutation, {
      requestId: 'stop',
      searchId: await readStandaloneSearchId(f),
      spaceControl: OLD_CONTROL,
    });
  } finally {
    await f.db.disconnect();
  }
});

test('another device of the same person takes over a running game and the room hears about it', async () => {
  const f = await deviceControlFixture();
  const move = (requestId: string, spaceControl: typeof OLD_CONTROL) =>
    f.run(playMultiplayerMoveMutation, { ...MOVE, requestId, spaceControl });
  try {
    await f.run(takeMultiplayerDeviceControlMutation, OLD_CONTROL);
    await expect(move('before', LAPTOP)).rejects.toThrow(REFUSED);
    await f.run(takeMultiplayerDeviceControlMutation, LAPTOP);
    await move('after', LAPTOP);
    expect((await f.game())?.revision).toBe(1);
    await expect(
      f.run(resignMultiplayerMutation, {
        gameId: MOVE.gameId,
        requestId: 'late',
        spaceControl: OLD_CONTROL,
      })
    ).rejects.toThrow(REFUSED);
    const news = await readSeatControlOutbox(f);
    expect(JSON.parse(news[1]?.payload ?? '{}')).toMatchObject({
      clientId: LAPTOP.clientId,
      epoch: 2,
    });
  } finally {
    await f.db.disconnect();
  }
});

async function expectTakeover(f: Fixture, laptopHash: string) {
  const outbox = await readSeatControlOutbox(f);
  expect(outbox).toHaveLength(2);
  expect(JSON.parse(outbox[1]?.payload ?? '{}')).toEqual({
    ownerId: f.env.actorId,
    clientId: LAPTOP.clientId,
    tokenHash: laptopHash,
    epoch: 2,
  });
}

function cachedPlayer(f: Fixture) {
  const bobReads: string[] = [];
  const bobEnv = {
    ...f.env,
    actorId: 'bob',
    accountId: 'bob',
    rooms: emptyMatchRooms(async (topic) => {
      bobReads.push(topic);
      return SpaceDeviceControlAttr.controls({ bob: OLD_CONTROL });
    }),
  };
  const bobMove = (requestId: string, revision: number) =>
    f.db.transaction((tx) =>
      playMultiplayerMoveMutation.run(
        { tx, env: bobEnv },
        {
          spaceId: 'other-space',
          gameId: MOVE.gameId,
          requestId,
          revision,
          uci: 'step',
          spaceControl: OLD_CONTROL,
        }
      )
    );
  return { bobReads, bobMove };
}
