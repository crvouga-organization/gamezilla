import { expect, spyOn, test } from 'bun:test';
import * as user from '@libs/auth-client-ts/use-current-user';
import {
  type GameRecordOutcome,
  recordOutcome,
} from '@libs/game-session-client-ts/game-record-label';
import { useGameRecords } from '@libs/game-session-client-ts/use-game-records';
import * as room from '@libs/spaces-client-ts/use-space-room-selector';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import * as sync from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import * as turn from '@pkgs/turn-game-client-ts/turn-games-context';
import {
  createTurnGames,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { createRoot, flush } from 'solid-js';
import { raceGame } from './reference-race-game';
import { pendingSyncEngine } from './synced-clock-fixture';

const NEWEST_FIRST: readonly {
  readonly outcome: string;
  readonly winners: readonly GameSide[];
}[] = [
  { outcome: 'black,red,blue', winners: ['black', 'red', 'blue'] },
  { outcome: 'white,red', winners: ['white', 'red'] },
  { outcome: 'red', winners: ['red'] },
  { outcome: 'draw', winners: ['white', 'black', 'red', 'blue'] },
  { outcome: 'aborted', winners: [] },
];

const SEEN: Readonly<Record<string, (GameRecordOutcome | null)[]>> = {
  alice: ['lost', 'won', 'lost', 'draw', 'cancelled'],
  bob: ['won', 'lost', 'lost', 'draw', 'cancelled'],
  carol: ['won', 'won', 'won', 'draw', 'cancelled'],
  dan: ['won', 'lost', 'lost', 'draw', 'cancelled'],
  guest: [null, null, null, null, null],
};

async function playedGames() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  await db.run(sql`CREATE TABLE chess_multiplayer_setups (
    id TEXT PRIMARY KEY, game_id TEXT, setup TEXT, owner_id TEXT, deleted_at TEXT)`);
  await db.run(sql`CREATE TABLE chess_multiplayer_hands (
    id TEXT PRIMARY KEY, game_id TEXT, hand TEXT, owner_id TEXT, deleted_at TEXT)`);
  await db.run(sql`CREATE TABLE chess_multiplayer_games (
    id TEXT PRIMARY KEY, outcome TEXT, winners TEXT, fen TEXT, updated_at TEXT, time_control TEXT,
    white_id TEXT DEFAULT 'alice', black_id TEXT DEFAULT 'bob', red_id TEXT DEFAULT 'carol',
    blue_id TEXT DEFAULT 'dan', deleted_at TEXT)`);
  const { rules } = raceGame.registration;
  await db.run(sql`INSERT INTO chess_multiplayer_games (id, outcome, winners, fen, updated_at)
    VALUES ${bulk(NEWEST_FIRST.map(({ outcome }, age) => [outcome, outcome.includes(',') ? 'draw' : outcome, outcome.includes(',') ? outcome : null, rules.initial(), `2026-12-0${9 - age}`]))}`);
  return db;
}

function readingFrom(db: SyncEngine['db']) {
  const reads: Promise<void>[] = [];
  const watch = <T extends Record<string, unknown>>(query: Sql<T>) => {
    let rows: readonly T[] | null = null;
    return {
      getSnapshot: () => rows ?? [],
      getHydrated: () => rows !== null,
      subscribe: (changed: () => void) => {
        reads.push(
          db.query(query).then((read) => {
            rows = read;
            changed();
          })
        );
        return () => undefined;
      },
    };
  };
  const engine: SyncEngine = { ...pendingSyncEngine(), watch };
  const settled = async () => {
    await Promise.all(reads);
    flush();
  };
  return { engine, settled };
}

test('the history of matched games names everybody who shared a victory and calls it won for them alone', async () => {
  const db = await playedGames();
  const { engine, settled } = readingFrom(db);
  const spies = [
    spyOn(user, 'useMyId').mockReturnValue(() => 'alice'),
    spyOn(turn, 'useTurnGames').mockReturnValue(
      createTurnGames([raceGame.registration])
    ),
    spyOn(room, 'useSpaceRoomSelector').mockImplementation(
      (read) => () => read({})
    ),
    spyOn(sync, 'useSyncEngineInstance').mockReturnValue(engine),
  ];
  const { history, dispose } = createRoot((dispose) => ({
    history: useGameRecords(() => raceGame.registration.rules.id),
    dispose,
  }));
  try {
    await settled();
    const records = history.records();
    expect(
      records.map(({ id, winners }) => ({ outcome: id, winners }))
    ).toEqual([...NEWEST_FIRST]);
    for (const [person, seen] of Object.entries(SEEN))
      expect(records.map((record) => recordOutcome(record, person))).toEqual(
        seen
      );
  } finally {
    dispose();
    for (const spy of spies) spy.mockRestore();
    await db.disconnect();
  }
});
