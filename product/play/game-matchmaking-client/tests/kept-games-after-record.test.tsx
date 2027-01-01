import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SyncedMatchActivity } from '@product/game-matchmaking-client/profile-match-activity';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';

import { cleanup } from '@solidjs/testing-library';
import { ME, okResponse, openEngine, settle } from './result-engine';

afterEach(cleanup);

const VALUES: Readonly<Record<string, unknown>> = {
  matchRecord: { finished: 3, won: 2, drawn: 0 },
  matchActivity: {
    recent: [
      {
        id: 'played',
        gameId: null,
        result: 'won',
        startedAt: '2026-11-28T07:00:00Z',
      },
    ],
  },
  matchKeptRecord: { finished: 2, won: 1, drawn: 1 },
  matchKeptActivity: {
    recent: [
      {
        id: 'kept',
        gameId: null,
        result: 'draw',
        startedAt: '2026-11-29T07:00:00Z',
      },
    ],
  },
  matchLeaderboard: { overall: { entries: [], total: 0 }, games: [] },
};

const KEPT = ['matchKeptRecord', 'matchKeptActivity'];

function mountActivity(engine: SyncEngine, userId: string) {
  const time = createHarnessClock();
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <SyncEngineProvider value={engine}>
          <GamesRegistryProvider value={[]}>
            <SyncedMatchActivity userId={userId} />
          </GamesRegistryProvider>
        </SyncEngineProvider>
      </TaskContext>
    </ClockProvider>
  ));
}

test.each(['stats', 'history'])(
  'a player with private %s still shares the other results from matched and friend games',
  async (hidden) => {
    const statsPrivate = hidden === 'stats';
    const denied = statsPrivate
      ? ['matchRecord', 'matchKeptRecord']
      : ['matchActivity', 'matchKeptActivity'];
    const asked: string[] = [];
    const engine = await openEngine(
      SqlClientImplBunSqlite.openMemory(),
      async (batch) =>
        batch.map(({ name }) => {
          asked.push(name);
          return denied.includes(name)
            ? { status: 'denied' as const }
            : okResponse(VALUES[name], '0001');
        }),
      []
    );
    const view = mountActivity(engine, 'morgan');
    try {
      await engine.connect();
      await settle();
      if (statsPrivate) {
        const feed = view.getByTestId(
          'profile-match-activity-feed'
        ).textContent;
        expect(feed).toContain('Won');
        expect(feed).toContain('Draw');
        expect(feed.indexOf('Draw')).toBeLessThan(feed.indexOf('Won'));
        expect(view.getByText('Stats are private')).toBeVisible();
        expect(view.queryByTestId('profile-matches-finished')).toBeNull();
        expect(view.queryByText('Wins')).toBeNull();
        expect(asked).not.toContain('matchKeptRecord');
      } else {
        expect(
          view.getByTestId('profile-matches-finished').textContent
        ).toContain('5');
        expect(view.getByTestId('profile-matches-won').textContent).toContain(
          '3'
        );
        expect(view.getByTestId('profile-matches-drawn').textContent).toContain(
          '1'
        );
        expect(view.getByText('Match history is private')).toBeVisible();
        expect(view.queryByTestId('profile-match-activity-feed')).toBeNull();
        expect(view.queryByText(/^Started /)).toBeNull();
        expect(asked).not.toContain('matchKeptActivity');
      }
      expect(view.queryByTestId('profile-match-activity-empty')).toBeNull();
    } finally {
      await engine.disconnect();
    }
  }
);

test('a denial on refresh clears the entire affected section, including previously saved games', async () => {
  let blocked = '';
  let checkpoint = 0;
  const engine = await openEngine(
    SqlClientImplBunSqlite.openMemory(),
    async (batch) =>
      batch.map(({ name }) => {
        if (name === blocked) return { status: 'denied' };
        checkpoint += 1;
        return okResponse(VALUES[name], String(checkpoint).padStart(4, '0'));
      }),
    []
  );
  const view = mountActivity(engine, 'morgan');
  try {
    await engine.connect();
    await settle();
    expect(view.getByTestId('profile-match-activity-feed')).toBeVisible();
    expect(view.getByTestId('profile-matches-finished')).toBeVisible();

    blocked = 'matchKeptActivity';
    await engine.refreshQueries();
    await settle();
    expect(view.getByText('Match history is private')).toBeVisible();
    expect(view.queryByTestId('profile-match-activity-feed')).toBeNull();
    expect(view.queryByText(/^Started /)).toBeNull();
    expect(view.getByTestId('profile-matches-finished').textContent).toContain(
      '5'
    );

    blocked = 'matchRecord';
    await engine.refreshQueries();
    await settle();
    expect(view.getByText('Stats are private')).toBeVisible();
    expect(view.queryByTestId('profile-matches-finished')).toBeNull();
    expect(
      view.getByTestId('profile-match-activity-feed').textContent
    ).toContain('Draw');
  } finally {
    await engine.disconnect();
  }
});

test('kept games are asked for after the record lands, and the record waits for both', async () => {
  const batches: string[][] = [];
  const record = Promise.withResolvers<void>();
  const kept = Promise.withResolvers<void>();
  const engine = await openEngine(
    SqlClientImplBunSqlite.openMemory(),
    async (batch) => {
      const names = batch.map(({ name }) => name);
      batches.push(names);
      if (names.includes('matchRecord')) await record.promise;
      if (names.some((name) => KEPT.includes(name))) await kept.promise;
      return batch.map(({ name }) => okResponse(VALUES[name], '0001'));
    },
    []
  );
  const view = mountActivity(engine, ME);
  try {
    await engine.connect();
    await settle();
    expect(batches.flat()).toContain('matchRecord');
    expect(batches.flat().filter((name) => KEPT.includes(name))).toEqual([]);
    const placeholder = view.container.innerHTML;
    expect(view.queryByTestId('profile-matches-finished')).toBeNull();

    record.resolve();
    await settle();
    const keptBatch = batches.findIndex((names) =>
      names.some((name) => KEPT.includes(name))
    );
    expect(keptBatch).toBeGreaterThan(0);
    expect(batches[keptBatch]).not.toContain('matchRecord');
    expect(view.queryByTestId('profile-matches-finished')).toBeNull();
    expect(view.container.innerHTML).toBe(placeholder);

    kept.resolve();
    await settle();
    expect(view.getByTestId('profile-matches-finished').textContent).toContain(
      '5'
    );
    expect(view.getByTestId('profile-matches-won').textContent).toContain('3');
    const feed = view.getByTestId('profile-match-activity-feed').textContent;
    expect(feed.indexOf('Draw')).toBeLessThan(feed.indexOf('Won'));
  } finally {
    await engine.disconnect();
  }
});
