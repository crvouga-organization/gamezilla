import { afterEach, expect, test } from 'bun:test';
import {
  type CompanionReading,
  type ReviewedGame,
  useCompanionReading,
} from '@libs/game-session-client-ts/use-companion-reading';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import type {
  GameCompanion,
  GameReviewer,
  ReviewRequest,
} from '@pkgs/turn-game-shared-ts/game-companion';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { cleanup } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, flush } from 'solid-js';

afterEach(cleanup);

const game: ReviewedGame = {
  id: 'replay',
  position: 'p2',
  moves: [
    { action: 'a', label: 'A', before: 'p0', after: 'p1' },
    { action: 'b', label: 'B', before: 'p1', after: 'p2' },
  ],
  viewer: 'white',
  outcome: 'drawn',
};

const rules: GameRules = {
  id: 'fixture',
  initial: () => 'p0',
  recognizes: () => true,
  play: () => null,
  replay: () => 'p0',
  legal: () => [],
  canWin: () => true,
  moves: () => game.moves,
};
const games = createTurnGames([{ rules, capabilities: {} }]);

type Load = () => Promise<GameCompanion>;
function presentation(companion: Load): GamePresentation<JSX.Element> {
  return {
    id: rules.id,
    name: () => 'Fixture',
    companion,
    canFlip: true,
    Board: () => null,
    sideLabel: String,
    endingDescription: String,
    endingLabel: String,
    cues: () => [],
    frame: {
      drawOffers: false,
      players: fixedPlayers(2),
      options: [],
      seats: standardSeats(),
      createBoard: boardOnly(() => null),
      turnStatus: () => null,
      result: () => ({ scoreLabel: null, standings: [] }),
    },
  };
}

const failures = [
  'load',
  'review',
  'think',
  'next',
  'incomplete',
  'duplicate ply',
  'recap',
] as const;
type Failure = (typeof failures)[number];

function reviewer(request: ReviewRequest, failure?: Failure): GameReviewer {
  if (failure === 'review') throw new Error('review failed');
  let ply = 0;
  return {
    total: request.moves.length,
    think: () => {
      if (ply === 1 && failure === 'think') throw new Error('think failed');
      return true;
    },
    next: () => {
      if (ply === 1 && failure === 'next') throw new Error('next failed');
      if (ply === 1 && failure === 'incomplete') return null;
      const move = request.moves[ply];
      if (!move) return null;
      ply += 1;
      return {
        ply: failure === 'duplicate ply' ? 1 : ply,
        side: ply === 1 ? 'white' : 'black',
        label: failure ? 'stale' : move.label,
        message: move.action ?? '',
        grade: 'good',
        firstSeatShare: 0.5,
        accuracy: 100,
        score: '0',
        better: null,
        remarks: [],
        mood: 'calm',
      };
    },
  };
}

function fixture(failure?: Failure) {
  const requests: ReviewRequest[] = [];
  let loads = 0;
  const companion: GameCompanion = {
    review: (request) => {
      requests.push(request);
      return reviewer(request, loads === 1 ? failure : undefined);
    },
    recap: ({ viewer, outcome }) => {
      if (loads === 1 && failure === 'recap') throw new Error('recap failed');
      return { message: `${viewer} ${outcome}`, mood: 'pleased' };
    },
    reading: () => ({ mood: 'thinking', message: 'Reading' }),
    suggest: () => null,
    watch: () => [],
    greet: () => {
      throw new Error('live only');
    },
    outlook: () => {
      throw new Error('live only');
    },
  };
  function load() {
    loads += 1;
    if (loads === 1 && failure === 'load')
      return Promise.reject(new Error('offline'));
    return Promise.resolve(companion);
  }
  return { requests, companion, load };
}

function mount(load: Load) {
  const { clock, timers } = createHarnessClock();
  const [current, setCurrent] = createSignal<ReviewedGame | null>(game);
  let read: Accessor<CompanionReading | null> = () => null;
  function Probe(): JSX.Element {
    read = useCompanionReading(current);
    return null;
  }
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TurnGamesProvider rules={games} presentations={[presentation(load)]}>
        <Probe />
      </TurnGamesProvider>
    </ClockProvider>
  ));
  flush();
  async function advance(ticks = 5) {
    flush();
    for (let i = 0; i < 6; i++) await Promise.resolve();
    flush();
    clock.advance(0);
    for (let i = 0; i < ticks; i++) {
      clock.advance(1);
      flush();
    }
  }
  return {
    advance,
    show: (next: ReviewedGame) => {
      setCurrent(next);
      flush();
    },
    reading: () => present(read(), 'review'),
    pending: clock.nextDueAt,
    elapse: (ms: number) => {
      clock.advance(ms);
      flush();
    },
  };
}

for (const failure of failures) {
  test('retry after ' + failure + ' starts a clean review', async () => {
    const source = fixture(failure);
    const replay = mount(source.load);
    await replay.advance();
    const failed = replay.reading();
    expect(failed.total).toBe(2);
    expect(failed.verdicts).toEqual([]);
    expect(replay.pending()).toBeNull();
    present(failed.retry, 'retry')();
    await replay.advance();
    const retried = replay.reading();
    expect(retried.retry).toBeUndefined();
    expect(retried.verdicts.map((v) => v.label)).toEqual(['A', 'B']);
    expect(retried.summary.message).toBe('white drawn');
    expect(replay.pending()).toBeNull();
  });
}

test('a copied record preserves work while edits at the same length restart it', async () => {
  const source = fixture();
  const replay = mount(source.load);
  await replay.advance(1);
  expect(replay.reading().verdicts).toHaveLength(1);
  replay.show({ ...game, moves: game.moves.map((move) => ({ ...move })) });
  await replay.advance();
  expect(source.requests).toHaveLength(1);
  const position = { ...game, position: 'other' };
  replay.show(position);
  await replay.advance(1);
  expect(source.requests).toHaveLength(2);
  const moves = game.moves.map((move, i) =>
    i ? move : { ...move, action: 'x' }
  );
  replay.show({ ...position, moves });
  await replay.advance();
  expect(source.requests).toHaveLength(3);
  expect(replay.reading().verdicts.map((v) => v.message)).toEqual(['x', 'b']);
  replay.show({ ...position, moves, viewer: 'black' });
  await replay.advance();
  expect(source.requests).toHaveLength(4);
  expect(replay.reading().summary.message).toBe('black drawn');
  expect(replay.reading().analysis?.viewer).toBe('black');
  replay.show({ ...position, moves, viewer: 'black', outcome: 'won' });
  await replay.advance();
  expect(replay.reading().summary.message).toBe('black won');
});

test('a retry from an earlier review cannot restart another viewer’s review', async () => {
  const source = fixture('next');
  const replay = mount(source.load);
  await replay.advance();
  const retry = present(replay.reading().retry, 'retry');
  replay.show({ ...game, viewer: 'black' });
  await replay.advance(1);
  retry();
  await replay.advance();
  expect(source.requests).toHaveLength(2);
  expect(replay.reading().summary.message).toBe('black drawn');
});

for (const late of ['resolve', 'reject'] as const) {
  test(
    'a late ' + late + ' from a prior viewer leaves the current review alone',
    async () => {
      const pending = Promise.withResolvers<GameCompanion>();
      const stale = fixture();
      const active = fixture();
      let first = true;
      const replay = mount(() => {
        if (!first) return active.load();
        first = false;
        return pending.promise;
      });
      await replay.advance();
      replay.show({ ...game, viewer: 'black' });
      await replay.advance();
      const completed = replay.reading();
      expect(completed.summary.message).toBe('black drawn');
      if (late === 'resolve') pending.resolve(stale.companion);
      else pending.reject(new Error('old load'));
      await replay.advance();
      expect(stale.requests).toHaveLength(0);
      expect(replay.reading()).toEqual(completed);
      expect(replay.pending()).toBeNull();
    }
  );
}

test('a stalled analysis load can be retried and a late response cannot overwrite it', async () => {
  const late = Promise.withResolvers<GameCompanion>();
  const source = fixture();
  const stale = fixture();
  let calls = 0;
  const replay = mount(() => (++calls === 1 ? late.promise : source.load()));
  await replay.advance();
  replay.elapse(30_000);
  present(replay.reading().retry, 'retry timed out load')();
  await replay.advance();
  expect(replay.reading().summary.message).toBe('white drawn');
  late.resolve(stale.companion);
  await replay.advance();
  expect(stale.requests).toHaveLength(0);
  expect(replay.pending()).toBeNull();
});
