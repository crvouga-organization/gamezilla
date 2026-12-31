import { afterEach, expect, mock, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { newGameSession } from '@product/game-session-shared/game-session-state';
import { createRoot, createSignal, flush } from 'solid-js';
import { useHistoryReplays } from '../src/history-replays';
import { loadReplays } from '../src/replay-actor';
import { replayHost } from './replay-host';

const rules: GameRules = {
  id: 'example',
  recognizes: (fen) => fen !== 'foreign',
  initial: () => '',
  moves: (fen, pgn) => [{ before: '', after: fen, label: pgn }],
  legal: () => [],
  canWin: () => true,
  replay: () => '',
  play: () => null,
};

const game = {
  id: 'one',
  fen: 'final',
  pgn: 'move',
  revision: 1,
  turn_times: '1,white,10,100;',
  outcome: 'draw' as const,
};

type Match = Omit<typeof game, 'outcome'> & { outcome: 'ongoing' | 'draw' };
const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});
function historyReplays() {
  return createRoot((dispose) => {
    disposers.push(dispose);
    const [games, setGames] = createSignal<readonly Match[]>([]);
    const [selected, setRules] = createSignal(rules);
    const model = useHistoryReplays(games, selected);
    const update = (rows: readonly Match[], next: GameRules) => {
      setRules(next);
      setGames(rows);
      flush();
      return model.replays();
    };
    return Object.assign(update, model);
  });
}

test('pagination reuses checkpoints but refreshes corrected clocks and metadata', () => {
  const load = historyReplays();
  const first = load([game], rules).get(game.id);
  const changed = { ...game, turn_times: '1,white,20,90;' };
  const page = [changed, { ...game, id: 'two' }];
  const next = load(page, rules);
  expect(next).toEqual(historyReplays()(page, rules));
  expect(next.get(game.id)?.game).toBe(changed);
  expect(next.get(game.id)?.moves).toBe(first?.moves);
  expect(next.get(game.id)?.turnTimes?.[0]?.spentMs).toBe(20);
  expect(
    load([{ ...changed, revision: 0 }], rules).get(game.id)?.turnTimes
  ).toBeUndefined();
});

test('corrected games, new rules and evicted pages rebuild their checkpoints', () => {
  const load = historyReplays();
  const first = load([game], rules).get(game.id);
  for (const changed of [
    { ...game, pgn: 'other' },
    { ...game, fen: 'other' },
  ]) {
    expect(load([changed], rules)).toEqual(historyReplays()([changed], rules));
    load([game], rules);
  }
  const previous = load([game], rules).get(game.id);
  expect(load([game], { ...rules }).get(game.id)?.moves).toBe(previous?.moves);
  const others: GameRules = {
    ...rules,
    moves: (fen, pgn, actions) => rules.moves(fen, pgn, actions),
  };
  expect(load([game], others).get(game.id)?.moves).not.toBe(previous?.moves);
  expect(
    load(
      [
        { ...game, fen: 'foreign' },
        { ...game, outcome: 'ongoing' },
      ],
      rules
    ).size
  ).toBe(0);
  expect(load([game], rules).get(game.id)?.moves).not.toBe(first?.moves);
});

test('the history consumer offloads only changed games and ignores late pages', async () => {
  const moves = mock(rules.moves);
  const local = { ...rules, moves };
  const host = replayHost(createTurnGames([{ rules, capabilities: {} }]));
  try {
    const page = historyReplays();
    const games = Array.from({ length: 100 }, (_, i) => ({
      ...game,
      id: String(i),
    }));
    expect(page(games, local).size).toBe(0);
    expect(page.loading()).toBe(true);
    expect(host.sent.length).toBe(1);
    await host.deliver();
    page([game], local);
    expect(host.closed()).toBe(1);
    await host.drain();
    expect(page.loading()).toBe(false);
    expect([...page.replays().keys()]).toEqual([game.id]);
    const first = page.replays().get(game.id)?.moves;
    const corrected = { ...game, turn_times: '1,white,20,90;' };
    page([corrected], local);
    expect(page.replays().get(game.id)?.moves).toBe(first);
    expect(page.replays().get(game.id)?.turnTimes?.[0]?.spentMs).toBe(20);
    expect(host.sent).toHaveLength(2);
    page([corrected, ...games], local);
    expect(page.replays().size).toBe(1);
    await host.drain();
    expect(page.replays().size).toBe(101);
    expect(page.replays().get(game.id)?.moves).toBe(first);
    expect(host.sent).toHaveLength(15);
    expect(moves).not.toHaveBeenCalled();
    page([{ ...game, pgn: 'corrected' }], local);
    host.fail();
    await host.drain();
    expect(page.replays().get(game.id)?.moves[0]?.label).toBe('corrected');
    expect(moves).toHaveBeenCalledTimes(1);
  } finally {
    host.uninstall();
  }
});

test('space history sends only the public line and rebuilds corrected actions', async () => {
  const worker: GameRules = {
    ...rules,
    moves: (fen, _pgn, actions) => [
      { before: '', after: fen, label: actions.join(' ') },
    ],
  };
  const host = replayHost(
    createTurnGames([{ rules: worker, capabilities: {} }])
  );
  const session = newGameSession({
    id: 'private-id',
    position: 'final',
    creator: 'owner',
  });
  session.status = 'completed';
  const row = (uci: string) => ({
    ...session,
    moves: [{ uci, san: 'private label' }],
  });
  const [games, setGames] = createSignal([row('first')]);
  const model = createRoot((dispose) => {
    disposers.push(dispose);
    return useHistoryReplays(games, () => rules);
  });
  try {
    flush();
    await host.drain();
    expect(host.sent).toEqual([
      {
        kind: 'history',
        gameId: rules.id,
        games: [{ fen: 'final', pgn: '', actions: ['first'] }],
      },
    ]);
    setGames([row('second')]);
    flush();
    await host.drain();
    expect(model.replays().get(session.id)?.moves[0]?.label).toBe('second');
  } finally {
    host.uninstall();
  }
});

const publicLines = Array.from({ length: 25 }, (_, i) => ({
  fen: 'final',
  pgn: String(i),
  actions: [],
}));

test('without workers a slow history yields after two milliseconds and can be cancelled', () => {
  const { clock, timers } = createHarnessClock();
  const done = mock();
  const failed = mock();
  const moves = mock(rules.moves);
  const slow = { ...rules, moves };
  const stop = loadReplays(slow, publicLines, {
    timers,
    now: () => moves.mock.calls.length,
    done,
    failed,
  });
  expect(moves).toHaveBeenCalledTimes(2);
  expect(clock.nextDueAt()).toBe(1);
  stop?.();
  clock.advance(10);
  expect(moves).toHaveBeenCalledTimes(2);
  expect(done).not.toHaveBeenCalled();
  expect(failed).not.toHaveBeenCalled();
  expect(clock.nextDueAt()).toBeNull();
});

test('worker failure keeps completed history and bounds the remaining work per task', async () => {
  const { clock, timers } = createHarnessClock();
  const local = mock(rules.moves);
  const done = mock();
  const failed = mock();
  const host = replayHost(createTurnGames([{ rules, capabilities: {} }]));
  try {
    const fallback = { ...rules, moves: local };
    const stop = loadReplays(fallback, publicLines, {
      timers,
      done,
      failed,
    });
    for (let i = 0; i < 5 && host.sent.length < 2; i++) await host.deliver();
    expect(host.sent).toHaveLength(2);
    host.fail();
    await host.drain();
    expect(local).toHaveBeenCalledTimes(8);
    expect(done).not.toHaveBeenCalled();
    clock.advance(1);
    expect(local).toHaveBeenCalledTimes(16);
    clock.advance(1);
    expect(local).toHaveBeenCalledTimes(17);
    expect(clock.nextDueAt()).toBeNull();
    expect(done).toHaveBeenCalledExactlyOnceWith(
      publicLines.map(({ fen, pgn, actions }) => rules.moves(fen, pgn, actions))
    );
    expect(failed).not.toHaveBeenCalled();
    stop?.();
  } finally {
    host.uninstall();
  }
});

test('saved editions replay independently through rollback with and without a worker', async () => {
  const tag = '@rules/example/v2:';
  const second: GameRules = {
    ...rules,
    edition: 'v2',
    initial: () => tag + 'start',
    recognizes: (fen) => fen.startsWith(tag),
    moves: (fen) => [{ before: tag + 'start', after: fen, label: 'v2' }],
  };
  const rows = [
    { fen: 'final', pgn: 'original', actions: [] },
    { fen: '@rules/example/v3:future', pgn: 'foreign', actions: [] },
    { fen: tag + 'end', pgn: 'new', actions: [] },
  ];
  for (const current of [rules, second, rules, second]) {
    const catalogue = createTurnGames([
      {
        rules: current,
        retainedRules: [current === rules ? second : rules],
        capabilities: {},
      },
    ]);
    const done = mock((_lines: unknown) => undefined);
    loadReplays(current, rows, {
      catalogue,
      done,
      failed: () => {
        throw new Error('local failure');
      },
    });
    const expected = [
      [{ before: '', after: 'final', label: 'original' }],
      null,
      [{ before: tag + 'start', after: tag + 'end', label: 'v2' }],
    ];
    expect(done).toHaveBeenCalledWith(expected);
    const host = replayHost(catalogue);
    try {
      done.mockClear();
      loadReplays(current, rows, {
        catalogue,
        done,
        failed: () => {
          throw new Error('worker failure');
        },
      });
      expect(host.sent).toHaveLength(1);
      await host.drain();
      expect(done).toHaveBeenCalledWith(expected);
    } finally {
      host.uninstall();
    }
  }
});
