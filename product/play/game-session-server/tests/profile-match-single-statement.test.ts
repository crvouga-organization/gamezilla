import { expect, test } from 'bun:test';
import { attachRequestReadScope } from '@platform/sql-client-shared/statement-cache';
import type { Sql } from '@platform/sql-shared/sql';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { multiplayerSessionQuery } from '@product/match-projection-shared/multiplayer-session-query';
import { multiplayerSpaceQuery } from '@product/match-projection-shared/multiplayer-space-query';
import { profileMatchRunners } from '@product/game-session-server/profile-match-runners';

test('profile match runners declare singleStatement to avoid per-query snapshot transactions', () => {
  const runners = profileMatchRunners(createTurnGames([]));
  expect(runners.length).toBe(7);
  for (const runner of runners) {
    expect('singleStatement' in runner && runner.singleStatement).toBe(true);
  }
});

test('multiplayerSessionQuery and multiplayerSpaceQuery dispatch independent reads concurrently', async () => {
  const trackConcurrency = () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const db = {
      async query(statement: Sql<unknown>): Promise<Record<string, unknown>[]> {
        inFlight += 1;
        if (inFlight > maxInFlight) maxInFlight = inFlight;
        await Promise.resolve();
        await Promise.resolve();
        inFlight -= 1;
        if (statement.sql.includes('FROM spaces')) {
          return [
            { id: 'space-1', host_member_id: 'host-1', deleted_at: null },
          ];
        }
        return [];
      },
    };
    return { db, maxInFlight: () => maxInFlight };
  };

  const sessionTracker = trackConcurrency();
  await multiplayerSessionQuery.run(
    {
      db: sessionTracker.db,
      env: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    {}
  );
  expect(sessionTracker.maxInFlight()).toBe(3);

  const spaceTracker = trackConcurrency();
  await multiplayerSpaceQuery.run(
    {
      db: spaceTracker.db,
      env: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    { spaceId: 'space-1' }
  );
  expect(spaceTracker.maxInFlight()).toBeGreaterThanOrEqual(3);
});

function trackAuthorizeWave() {
  let inFlight = 0;
  let maxInFlight = 0;
  const queries: string[] = [];
  const db = {
    async query(statement: Sql<unknown>): Promise<Record<string, unknown>[]> {
      queries.push(statement.sql);
      if (statement.sql.includes('admitted_people')) return [{ admitted: 1 }];
      inFlight += 1;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await Promise.resolve();
      await Promise.resolve();
      inFlight -= 1;
      if (statement.sql.includes('FROM spaces')) {
        return [
          {
            host_id: 'host-1',
            host_member_id: 'host-1',
            host_account_id: 'host-1',
            joined_id: 'space-1:guest-1',
          },
        ];
      }
      return [];
    },
  };
  return { db, maxInFlight: () => maxInFlight, queries };
}

test('profile match runners and multiplayerSpaceQuery pipeline authorize reads in one wave and resolve guest space presence in one query', async () => {
  const matchRunner = profileMatchRunners(createTurnGames([]))[0];
  expect(matchRunner?.authorize).toBeDefined();
  const matchTracker = trackAuthorizeWave();
  await matchRunner?.authorize?.(
    {
      db: matchTracker.db,
      env: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    { userId: 'alice' }
  );
  expect(matchTracker.maxInFlight()).toBeGreaterThanOrEqual(2);

  const spaceAuthTracker = trackAuthorizeWave();
  const allowed = await multiplayerSpaceQuery.authorize?.(
    {
      db: spaceAuthTracker.db,
      env: {
        actorId: 'guest-1',
        deviceId: 'dev-1',
        accountId: 'guest-1',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    { spaceId: 'space-1' }
  );
  expect(allowed).toBe(true);
  expect(spaceAuthTracker.maxInFlight()).toBeGreaterThanOrEqual(2);
  expect(
    spaceAuthTracker.queries.filter((q) => q.includes('joined_id'))
  ).toHaveLength(1);
  expect(
    spaceAuthTracker.queries.filter((q) => q.includes('admitted_people'))
  ).toHaveLength(1);
});

test('profile match runners prefetch finished games in parallel for non-self viewers on a request read scope', async () => {
  const matchRunner = profileMatchRunners(createTurnGames([]))[0];
  expect(matchRunner?.authorize).toBeDefined();
  const tracker = trackAuthorizeWave();
  const scopedDb = attachRequestReadScope(tracker.db);
  await matchRunner?.authorize?.(
    {
      db: scopedDb,
      env: {
        actorId: 'alice',
        deviceId: 'dev-1',
        accountId: 'alice',
        isAnon: false,
        now: () => new Date(0),
      },
    },
    { userId: 'bob' }
  );
  expect(
    tracker.queries.some((q) => q.includes('chess_multiplayer_games'))
  ).toBe(true);

  const failingDb = attachRequestReadScope({
    async query(statement: Sql<unknown>): Promise<Record<string, unknown>[]> {
      if (
        statement.sql.includes('chess_multiplayer_games') ||
        statement.sql.includes('game_finished_sessions')
      ) {
        throw new Error('prefetch failed');
      }
      return [];
    },
  });
  await expect(
    matchRunner?.authorize?.(
      {
        db: failingDb,
        env: {
          actorId: 'alice',
          deviceId: 'dev-1',
          accountId: 'alice',
          isAnon: false,
          now: () => new Date(0),
        },
      },
      { userId: 'bob' }
    )
  ).resolves.toBe(true);
  await Promise.resolve();
});
