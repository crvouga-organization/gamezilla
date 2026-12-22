import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { userProfileViewRunner } from '@libs/friends-server-ts/social-profile-runners';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import { createMultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-creation';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { MULTIPLAYER_TABLES } from '@libs/game-matchmaking-shared-ts/multiplayer-tables';
import { playMultiplayerMoveMutation } from '@libs/game-matchmaking-shared-ts/play-multiplayer-move-mutation';
import { profileMatchRunners } from '@libs/game-session-server-ts/profile-match-runners';
import { PLAYABLE_GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { SPACES_TABLES } from '@libs/spaces-shared-ts/tables';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql, { retypeSql, type Sql } from '@pkgs/sql-root-shared-ts/sql';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import {
  type ComputedResult,
  isComputedResult,
} from '@pkgs/sync-engine-shared-ts/result-query';
import {
  createTurnGames,
  gameSides,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { present } from './present-value';

export const MATCHED_GAMES = createTurnGames(
  PLAYABLE_GAME_DEFINITIONS.map((game) => game.registration)
);

const PEOPLE = ['alice', 'bob', 'carol', 'dave'];
const MATCH_ID = 'match';
const PLAYED_AT = new Date(1_000);
const TABLES = [
  ...BILLING_TABLES,
  ...FRIENDS_TABLES,
  ...MULTIPLAYER_TABLES,
  ...PROFILE_TABLES,
  ...SPACES_TABLES,
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
];

function idsDealing(seed: number): () => string {
  let drawn = 0;
  return () => {
    drawn += 1;
    const word = Math.imul(seed * 1009 + drawn, 0x9e3779b1) >>> 0;
    return `${word.toString(16).padStart(8, '0')}-${drawn}`;
  };
}

function spaceOf(person: string): string {
  return `space-of-${person}`;
}

async function openDb(people: readonly string[]): Promise<SqlClient> {
  const db = await openConformanceDb(TABLES);
  await reconcileOutbox(db);
  for (const person of people)
    await db.run(sql`INSERT INTO spaces (id, host_id, host_member_id, host_account_id)
      VALUES (${spaceOf(person)}, ${person}, ${person}, ${person})`);
  return db;
}

export type ServerMatch = AsyncDisposable & {
  readonly db: SqlClient;
  readonly people: readonly string[];
  readonly stored: () => Promise<MultiplayerGame>;
  readonly hand: () => Promise<string>;
  readonly play: (uci: string) => Promise<void>;
};

type Table = Pick<ServerMatch, 'db' | 'people'> & {
  readonly createId: () => string;
};

async function openGame(
  { db, people, createId }: Table,
  timeControl: string
): Promise<void> {
  const [whiteId = '', blackId = '', redId, blueId] = people;
  await db.transaction((tx) =>
    createMultiplayerGame(
      tx,
      {
        id: MATCH_ID,
        whiteId,
        blackId,
        ...(redId === undefined ? {} : { redId }),
        ...(blueId === undefined ? {} : { blueId }),
        timeControl,
        rematchOf: null,
        nowMs: 0,
        createId,
      },
      MATCHED_GAMES
    )
  );
}

async function playMove(
  { db, createId }: Table,
  { turn, revision }: MultiplayerGame,
  uci: string
): Promise<void> {
  const env = {
    actorId: turn,
    accountId: turn,
    deviceId: `device-of-${turn}`,
    isAnon: false,
    now: () => PLAYED_AT,
    serverNow: () => PLAYED_AT,
    createId,
    turnGames: MATCHED_GAMES,
  };
  await db.transaction((tx) =>
    playMultiplayerMoveMutation.run(
      { tx, env },
      {
        spaceId: spaceOf(turn),
        gameId: MATCH_ID,
        requestId: `move-${revision}`,
        revision,
        uci,
      }
    )
  );
}

export async function startServerMatch(
  timeControl: string,
  seed: number
): Promise<ServerMatch> {
  const sides = gameSides(MATCHED_GAMES.forControl(timeControl));
  const people = PEOPLE.slice(0, sides.length);
  const db = await openDb(people);
  const table: Table = { db, people, createId: idsDealing(seed) };
  await openGame(table, timeControl);
  const stored = async () =>
    present(await new MultiplayerGameRepository(db).byId(MATCH_ID), MATCH_ID);
  return {
    db,
    people,
    stored,
    hand: async () => {
      const { turn } = await stored();
      const [dealt] = await db.query(sql<{ hand: string }>`
        SELECT hand FROM chess_multiplayer_hands
        WHERE game_id = ${MATCH_ID} AND owner_id = ${turn}`);
      return present(dealt, `the hand of ${turn}`).hand;
    },
    play: async (uci) => playMove(table, await stored(), uci),
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

function plain<R>(output: R | ComputedResult<R>): R {
  return isComputedResult(output) ? output.value : output;
}

function rowsOf(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return retypeSql<Record<string, unknown>>(statement);
}

function asPerson(db: SqlClient, person: string): QueryCtx {
  return {
    db: { query: (statement) => db.query(rowsOf(statement)) },
    env: {
      actorId: person,
      deviceId: `device-of-${person}`,
      accountId: person,
      isAnon: false,
      now: () => PLAYED_AT,
    },
  };
}

const [record, activity, leaderboard] = profileMatchRunners(MATCHED_GAMES);

export async function shownToPerson({ db }: ServerMatch, person: string) {
  const ctx = asPerson(db, person);
  const own = { userId: person };
  const { recent } = plain(await activity.run(ctx, own));
  const profile = plain(await userProfileViewRunner.run(ctx, own));
  return {
    record: plain(await record.run(ctx, own)),
    history: recent.map(({ result }) => result),
    profile: { matches: profile.matchesCount, wins: profile.winsCount },
  };
}

export async function leaderboardOf({ db, people }: ServerMatch) {
  const viewer = present(people[0], 'a person at the table');
  const board = plain(
    await leaderboard.run(asPerson(db, viewer), { userId: viewer })
  );
  return board.overall.entries;
}
