import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { sideReview } from '@platform/turn-game-shared/game-companion';
import {
  newCandidate,
  pressCell,
  pressTile,
} from '@product/word-tiles-client/word-tiles-candidate';
import { previewCandidate } from '@product/word-tiles-client/word-tiles-preview';
import {
  loadWordTilesCompanion,
  wordTilesCompanion,
} from '@product/word-tiles-client/word-tiles-review';
import { playedWords } from '@product/word-tiles-client/word-tiles-word-history';
import * as analysis from '@product/word-tiles-shared/word-tiles-analysis';
import { parseCell } from '@product/word-tiles-shared/word-tiles-board';
import { benchmarkRack } from '@product/word-tiles-shared/word-tiles-equity';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import { WORD_TILES_RULES } from '@product/word-tiles-shared/word-tiles-rules';
import { TILES } from '@product/word-tiles-shared/word-tiles-tiles';

beforeAll(async () => {
  await loadLexicon(DEFAULT_LEXICON_KEY);
});

function idsOf(letters: string): number[] {
  const taken = new Set<number>();
  return [...letters].map((symbol) => {
    const tile = TILES.find((t) => t.symbol === symbol && !taken.has(t.id));
    if (!tile) throw new Error(`missing ${symbol}`);
    taken.add(tile.id);
    return tile.id;
  });
}

describe('wordTilesCompanion post-game review', () => {
  test('recognizes bingos and flags missed bonus squares with exact same tiles', () => {
    const actions = [
      'play:g8Z.h8O.i8O',
      'play:i9N.i10E',
      'play:d10T.e10R.f10A.g10I.h10N.j10E.k10S',
    ];
    const rules = WORD_TILES_RULES[2];
    const moves = rules.moves(
      rules.replay(actions, actions.length),
      actions.join(' '),
      actions
    );
    const reviewer = wordTilesCompanion.review({ moves, viewer: 'white' });
    const verdicts = moves.flatMap(() => reviewer.next() ?? []);

    expect(verdicts).toHaveLength(3);
    const first = present(verdicts[0], 'verdicts[0]');
    expect(first.better).not.toBeNull();
    expect(first.better?.label).toContain('ZOO across from f8');
    expect(first.better?.reason).toContain('64 points');
    expect(['mistake', 'blunder']).toContain(first.grade);

    const third = present(verdicts[2], 'verdicts[2]');
    expect(third.grade).toBe('great');
    expect(third.message).toBe('50-point seven-tile bonus.');
    expect(third.label).toContain('TRAINEES d10 60');
    expect(third.score).toBe('Score 84–4');

    const summary = sideReview(verdicts, 'white');
    expect(summary.accuracy).toBeGreaterThan(0);
    expect(summary.accuracy).toBeLessThanOrEqual(100);

    const recap = wordTilesCompanion.recap({
      id: 'game',
      viewer: 'white',
      outcome: 'won',
      verdicts,
    });
    expect(recap.message).toContain('turn 1');
  });
});

describe('live word strength meter', () => {
  test('annotates preview with percentage of best and seven-tile bonus availability', async () => {
    const lex = await loadLexicon(DEFAULT_LEXICON_KEY);
    const start = WORD_TILES_RULES[2].initial();
    const pos = present(decodePosition(start), 'start');
    const rack = idsOf('RETAINS');
    const bench = benchmarkRack({
      board: pos.board,
      rack,
      trie: lex.trie,
      budget: 20_000,
    });

    let candidate = newCandidate(start, rack.join(','));
    for (const [idx, sq] of [
      [0, 'g8'],
      [3, 'h8'],
      [2, 'i8'],
    ] as const) {
      candidate = pressCell(
        pressTile(candidate, present(rack[idx], 'tile')),
        present(parseCell(sq), sq)
      );
    }
    const preview = previewCandidate(
      pos,
      candidate,
      { status: 'ready', lexicon: lex },
      bench
    );
    expect(preview.playable).toBe(true);
    expect(preview.message).toContain('7-tile bonus available');
  });
});

test('only the owner can see a missed bingo from their private rack', () => {
  const rules = WORD_TILES_RULES[3];
  const actions = ['play:g8R.h8A.i8T', 'pass', 'pass'];
  const moves = rules.moves(rules.replay(actions, actions.length), '', actions);
  const request = { moves, privateHand: '1,2|0|RETAINS' };
  const first = wordTilesCompanion
    .review({ ...request, viewer: 'white' })
    .next();
  expect(first?.message).toStartWith('66 points short. Best score: 72.');
  expect(first?.score).toBe('Score 6–0–0');
  expect(first?.message).toContain('Missed seven-tile');
  expect(first?.message).toContain('equity change');
  expect(first?.better?.action.split('.')).toHaveLength(7);
  for (const viewer of ['black', 'red', null] as const) {
    const publicMove = wordTilesCompanion.review({ ...request, viewer }).next();
    expect(publicMove?.better).toBeNull();
    expect(publicMove?.message).not.toContain('66 points short');
    expect(publicMove?.score).toBe('Score 6–0–0');
  }
});

test('review continues after adjudication', () => {
  const rules = WORD_TILES_RULES[2];
  const moves = recorded(rules, [
    'r1.double~play:g8C.h8A.i8T',
    'r1.double~overruled',
    'r1.double~pass',
  ]);
  const report = wordTilesCompanion.review({ moves, viewer: 'white' });
  expect(report.next()?.ply).toBe(1);
  expect(report.next()?.message).toContain('challenge failed');
  expect(report.next()?.ply).toBe(3);
});

test('word history keeps earlier forms and drops successfully challenged plays', () => {
  const rules = WORD_TILES_RULES[2];
  const moves = recorded(rules, ['play:g8C.h8A.i8T', 'play:j8S']);
  expect(playedWords(moves).map((w) => w.word)).toEqual(['CAT', 'CATS']);
  expect(playedWords(moves)[0]?.points).toBe(10);
  expect(
    playedWords(recorded(rules, ['r1.double~play:g8W.h8N', 'r1.double~upheld']))
  ).toEqual([]);
});

function recorded(
  rules: (typeof WORD_TILES_RULES)[2],
  actions: readonly string[]
) {
  return rules.moves(rules.replay(actions, actions.length), '', actions);
}

test('remote review waits for one turn at a time and preserves private and challenge grades', async () => {
  const localCompanion = await loadWordTilesCompanion();
  const moves = recorded(WORD_TILES_RULES[2], [
    'r1.short.double~play:g8R.h8A.i8T',
    'r1.short.double~accept',
    'r1.short.double~play:g9X.h9I',
    'r1.short.double~accept',
  ]);
  const request = {
    moves,
    privateHand: '1,2|0|RETAINS',
    viewer: 'white',
  } as const;
  const local = localCompanion.review(request);
  const expected = moves.map(() => local.next());
  expect(expected[0]?.message).toContain('equity change');
  expect(expected[3]?.grade).toBe('miss');
  const actor = analysis.wordTilesActor();
  const tasks: Promise<analysis.Result>[] = [];
  const service = spyOn(analysis, 'wordTilesActor').mockReturnValue({
    ...actor,
    remote: true,
    ask(input, options) {
      const task = actor.ask(input, options);
      if (input.kind === 'review') tasks.push(task);
      return task;
    },
  });
  try {
    const reviewer = (await loadWordTilesCompanion()).review(request);
    for (const [index, verdict] of expected.entries()) {
      expect(reviewer.think()).toBe(false);
      expect(reviewer.think()).toBe(false);
      expect(tasks).toHaveLength(index + 1);
      await tasks[index];
      expect(reviewer.think()).toBe(true);
      expect(reviewer.next()).toEqual(verdict);
    }
    expect(reviewer.think()).toBe(true);
    expect(reviewer.next()).toBeNull();
  } finally {
    service.mockRestore();
  }
});
