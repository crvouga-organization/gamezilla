import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { Sql } from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import {
  type ComputedResult,
  isComputedResult,
} from '@platform/sync-engine-shared/result-query';
import {
  createTurnGames,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { createMultiplayerGame } from '@product/game-matchmaking-shared/game-creation';
import { MultiplayerGameRepository } from '@product/game-matchmaking-shared/game-repository';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { playMultiplayerMoveMutation } from '@product/game-matchmaking-shared/play-multiplayer-move-mutation';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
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
  finishedSessions,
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
        stakes: 'rated',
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
    play: async (uci) => playMove(table, await stored(), uci),
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

function plain<R>(output: R | ComputedResult<R>): R {
  return isComputedResult(output) ? output.value : output;
}

function rowsOf(statement: Sql<unknown>): Sql<Record<string, unknown>> {
  return Sql.retype<Record<string, unknown>>(statement);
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
