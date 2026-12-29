import { afterEach, expect, test } from 'bun:test';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import {
  type Rivalry,
  useRivalry,
} from '@product/game-session-client/use-rivalry';
import {
  type GameSession,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, render } from '@solidjs/testing-library';
import type { Accessor } from 'solid-js';
import { ME, okResponse, openEngine, settle } from './result-engine';

afterEach(cleanup);

const ENDED = Date.parse('2026-12-20T18:00:00.000Z');
const BEFORE = '2026-12-19T18:00:00.000Z';
const FRIEND = { kind: 'person', person: 'morgan' } as const;

const race: GameRules = {
  id: 'race',
  recognizes: (position) => position === 'race:end',
  initial: () => 'race:end',
  play: () => null,
  replay: () => '',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};
const rules = createTurnGames([{ rules: race, capabilities: {} }]);

function finished(over: Partial<GameSession> = {}): GameSession {
  return {
    ...newGameSession({ id: 'g', creator: ME, position: 'race:end' }),
    black: FRIEND,
    status: 'completed',
    outcome: 'white wins by finish',
    startedAt: ENDED - 60_000,
    endedAt: ENDED,
    ...over,
  };
}

type Count = {
  readonly countedUntil: string | null;
  readonly won: number;
  readonly lost: number;
};

async function sit(game: GameSession, first: Count | 'silent') {
  let count = first;
  let answers = 0;
  const asked: string[] = [];
  const engine = await openEngine(
    SqlClientImplBunSqlite.openMemory(),
    async (batch) => {
      const known = count;
      if (known === 'silent') return new Promise<never>(() => {});
      return batch.map(({ name, params }) => {
        if (name !== 'headToHead') return { status: 'denied' };
        asked.push(String(params['userId']));
        answers += 1;
        const { countedUntil, won, lost } = known;
        const games =
          won + lost === 0
            ? []
            : [{ gameId: 'race', played: won + lost, won, lost, drawn: 0 }];
        return okResponse(
          { countedUntil, games },
          String(answers).padStart(4, '0')
        );
      });
    }
  );
  const seen: Accessor<Rivalry | null>[] = [];
  function Table() {
    seen.push(
      useRivalry(
        () => game,
        () => ME
      )
    );
    return null;
  }
  render(() => (
    <SyncEngineProvider value={engine}>
      <TurnGamesProvider rules={rules} presentations={[]}>
        <Table />
      </TurnGamesProvider>
    </SyncEngineProvider>
  ));
  await engine.connect();
  await settle();
  return {
    asked,
    rivalry: () => seen[0]?.() ?? null,
    serverCounts: async (next: Count) => {
      count = next;
      await engine.refreshQueries();
      await settle();
    },
    leave: () => engine.disconnect(),
  };
}

test('a finished game joins the record at once and is never counted twice', async () => {
  const table = await sit(finished(), {
    countedUntil: BEFORE,
    won: 7,
    lost: 5,
  });
  expect(table.rivalry()).toEqual({ side: 'black', won: 8, lost: 5 });
  await table.serverCounts({
    countedUntil: new Date(ENDED).toISOString(),
    won: 8,
    lost: 5,
  });
  expect(table.rivalry()).toEqual({ side: 'black', won: 8, lost: 5 });
  await table.leave();
});

test('an old game seen again after newer ones adds nothing', async () => {
  const table = await sit(finished(), {
    countedUntil: '2026-12-24T09:00:00.000Z',
    won: 8,
    lost: 6,
  });
  expect(table.rivalry()).toEqual({ side: 'black', won: 8, lost: 6 });
  await table.leave();
});

test('the very first game between two people starts their record', async () => {
  const table = await sit(finished({ outcome: 'black wins by finish' }), {
    countedUntil: null,
    won: 0,
    lost: 0,
  });
  expect(table.rivalry()).toEqual({ side: 'black', won: 0, lost: 1 });
  await table.leave();
});

test('a game that scores nobody leaves the record as it was', async () => {
  const early = finished({
    outcome: 'draw',
    outcomeReason: 'participant withdrew',
  });
  const table = await sit(early, { countedUntil: BEFORE, won: 2, lost: 1 });
  expect(table.rivalry()).toEqual({ side: 'black', won: 2, lost: 1 });
  await table.leave();
  const strangers = await sit(early, { countedUntil: null, won: 0, lost: 0 });
  expect(strangers.rivalry()).toBeNull();
  await strangers.leave();
});

test('a record this device has not read is not guessed at', async () => {
  const table = await sit(finished(), 'silent');
  expect(table.rivalry()).toBeNull();
  await table.leave();
});

test.each([
  {
    why: 'a table of three',
    game: finished({
      sides: ['white', 'black', 'red'],
      red: { kind: 'person', person: 'cleo' },
    }),
  },
  {
    why: 'a game against the computer',
    game: finished({ black: { kind: 'bot', person: '' } }),
  },
  {
    why: 'somebody else’s game',
    game: finished({ white: { kind: 'person', person: 'cleo' } }),
  },
])('$why has no rivalry and asks for none', async ({ game }) => {
  const table = await sit(game, { countedUntil: null, won: 3, lost: 3 });
  expect(table.rivalry()).toBeNull();
  expect(table.asked).toEqual([]);
  await table.leave();
});

test('a game still being played keeps its result out of the record', async () => {
  const table = await sit(
    finished({ status: 'active', endedAt: null, outcome: '' }),
    { countedUntil: null, won: 3, lost: 3 }
  );
  expect(table.asked).toEqual(['morgan']);
  expect(table.rivalry()).toBeNull();
  await table.leave();
});
