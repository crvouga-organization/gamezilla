import { expect, test } from 'bun:test';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { SubmitMatchMove } from '@libs/game-matchmaking-shared-ts/match-room';
import { FIRST_MOVE_MS } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import { MultiplayerDeadline } from '@libs/game-matchmaking-shared-ts/multiplayer-deadline';
import { offerMultiplayerDrawMutation } from '@libs/game-matchmaking-shared-ts/multiplayer-draw-mutations';
import { settleDueGame } from '@libs/game-matchmaking-upkeep-shared-ts/settle-due-game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import { createTurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import {
  createAuthoritativeFixture,
  MINI_C4,
} from './authoritative-turn-match-fixture';

const GAME_ID = 'live';
const RULES = createTurnGames([MINI_C4.registration]);

type Fixture = Awaited<ReturnType<typeof createAuthoritativeFixture>>;

async function withLiveMatch(
  run: (match: {
    readonly fixture: Fixture;
    readonly play: (thinkingMs: number) => Promise<void>;
    readonly runDeadline: () => Promise<MultiplayerGame>;
  }) => Promise<void>
): Promise<void> {
  const fixture = await createAuthoritativeFixture(MINI_C4, GAME_ID);
  const people = [
    await fixture.connect('alice'),
    await fixture.connect('bob'),
  ] as const;
  let revision = 0;
  const flush = async () => {
    for (const { transport } of people) await transport.flush();
  };
  const play = async (thinkingMs: number) => {
    await flush();
    fixture.time.clock.advance(thinkingMs);
    const { client } = present(people[revision % 2], 'the side to move');
    const played = await client
      .command(SubmitMatchMove({ gameId: GAME_ID, revision, uci: '4' }))
      .wait();
    expect(played.kind).toBe('committed');
    revision += 1;
  };
  const runDeadline = async () => {
    const [due] = await fixture.db.query(
      sql<{
        available_at: string;
      }>`SELECT available_at FROM outbox_events WHERE type = ${MultiplayerDeadline.type} ORDER BY available_at DESC, id DESC LIMIT 1`
    );
    const nowMs = Date.parse(present(due, 'a scheduled deadline').available_at);
    fixture.time.clock.set(nowMs);
    await fixture.db.transaction((tx) =>
      settleDueGame(
        tx,
        { gameId: GAME_ID, nowMs, createId: fixture.env.createId },
        RULES,
        fixture.env.rooms
      )
    );
    return present(
      await new MultiplayerGameRepository(fixture.db).byId(GAME_ID),
      'the saved game'
    );
  };
  try {
    await run({ fixture, play, runDeadline });
  } finally {
    await fixture.dispose();
  }
}

// regression: live-game-cancelled-while-played
test('a game whose moves are only in the match room is saved, not cancelled, at the first-move deadline', async () => {
  await withLiveMatch(async ({ play, runDeadline }) => {
    for (let move = 0; move < 3; move += 1) await play(4_000);
    expect(await runDeadline()).toMatchObject({
      outcome: 'ongoing',
      reason: null,
      revision: 3,
      turn: 'bob',
    });
  });
});

// regression: live-game-cancelled-while-played
test('nobody loses on a clock that moves in the match room have already stopped', async () => {
  await withLiveMatch(async ({ fixture, play, runDeadline }) => {
    await play(4_000);
    await play(4_000);
    await fixture.db.transaction((tx) =>
      offerMultiplayerDrawMutation.run(
        { tx: wrapMutationDb(tx, fixture.env).tx, env: fixture.env },
        { spaceId: 'alice-space', gameId: GAME_ID, requestId: 'offer' }
      )
    );
    await play(45_000);
    expect(await runDeadline()).toMatchObject({
      outcome: 'ongoing',
      revision: 3,
      turn: 'bob',
      white_rating_diff: null,
    });
  });
});

test('a side that really runs out of time still loses, with every move kept', async () => {
  await withLiveMatch(async ({ play, runDeadline }) => {
    for (let move = 0; move < 3; move += 1) await play(4_000);
    await runDeadline();
    expect(await runDeadline()).toMatchObject({
      outcome: 'white',
      reason: 'timeout',
      revision: 3,
      black_ms: 0,
    });
  });
});

test('a first move nobody made still cancels the game', async () => {
  await withLiveMatch(async ({ fixture, runDeadline }) => {
    const startedAt = fixture.time.clock.now();
    expect(await runDeadline()).toMatchObject({
      outcome: 'aborted',
      reason: 'first move missed',
      revision: 0,
    });
    expect(fixture.time.clock.now() - startedAt).toBe(FIRST_MOVE_MS);
  });
});

test('a room whose clock runs behind never leaves an overdue game open', async () => {
  await withLiveMatch(async ({ fixture }) => {
    const nowMs = fixture.time.clock.now() + FIRST_MOVE_MS;
    fixture.time.clock.set(nowMs - 1);
    await fixture.db.transaction((tx) =>
      settleDueGame(
        tx,
        { gameId: GAME_ID, nowMs, createId: fixture.env.createId },
        RULES,
        fixture.env.rooms
      )
    );
    const saved = await new MultiplayerGameRepository(fixture.db).byId(GAME_ID);
    expect(saved?.outcome).toBe('aborted');
  });
});
