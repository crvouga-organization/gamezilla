import { expect, test } from 'bun:test';
import type { GameRules } from '@platform/turn-game-shared/game-rules';
import { historyReplays } from '../src/history-replays';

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
  expect(load([game], { ...rules }).get(game.id)?.moves).not.toBe(
    previous?.moves
  );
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
