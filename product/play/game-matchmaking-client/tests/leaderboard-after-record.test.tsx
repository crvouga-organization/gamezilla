import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { LeaderboardAfterRecord } from '@product/game-matchmaking-client/profile-match-leaderboard';
import { GamesRegistryProvider } from '@product/spaces-client/games-registry-context';

import { cleanup } from '@solidjs/testing-library';
import { ME, okResponse, openEngine, settle } from './result-engine';

afterEach(cleanup);

const RECORD = { finished: 3, won: 2, drawn: 0 };
const BOARD = {
  overall: { entries: [{ person: ME, wins: 2, games: 3, rank: 1 }], total: 1 },
  games: [],
};

test('the leaderboard is asked for after the match record lands, never in the same read', async () => {
  const batches: string[][] = [];
  let landRecord = () => undefined as void;
  const recordLanded = new Promise<void>((resolve) => {
    landRecord = resolve;
  });
  const engine = await openEngine(
    SqlClientImplBunSqlite.openMemory(),
    async (batch) => {
      batches.push(batch.map(({ name }) => name));
      if (batch.some(({ name }) => name === 'matchRecord')) await recordLanded;
      return batch.map(({ name }) =>
        okResponse(name === 'matchRecord' ? RECORD : BOARD, '0001')
      );
    },
    []
  );
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 320, height: 568 }}>
        <SyncEngineProvider value={engine}>
          <GamesRegistryProvider value={[]}>
            <LeaderboardAfterRecord
              userId={ME}
              viewerId={ME}
              onFindMatch={() => undefined}
            />
          </GamesRegistryProvider>
        </SyncEngineProvider>
      </TaskContext>
    </ClockProvider>
  ));
  try {
    await engine.connect();
    await settle();
    expect(batches.flat()).toContain('matchRecord');
    expect(batches.flat()).not.toContain('matchLeaderboard');
    expect(view.queryByText(/#1 of 1/)).toBeNull();

    landRecord();
    await settle();
    const leaderboardBatch = batches.findIndex((names) =>
      names.includes('matchLeaderboard')
    );
    expect(leaderboardBatch).toBeGreaterThan(0);
    expect(batches[leaderboardBatch]).not.toContain('matchRecord');
    expect(view.getByText(/#1 of 1/).textContent).toContain('3 matches');
  } finally {
    await engine.disconnect();
  }
});
