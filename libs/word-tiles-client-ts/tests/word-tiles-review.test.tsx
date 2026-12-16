import { afterEach, beforeAll, expect, test } from 'bun:test';
import { WordTilesBoardView } from '@libs/word-tiles-client-ts/word-tiles-board-view';
import {
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from '@libs/word-tiles-client-ts/word-tiles-board-view.example';
import { wordTilesCompanion } from '@libs/word-tiles-client-ts/word-tiles-review';
import { WordTilesStudy } from '@libs/word-tiles-client-ts/word-tiles-study';
import { loadLexicon } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  encodePosition,
  newPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { BLANK, TILES } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, fireEvent } from '@solidjs/testing-library';

afterEach(cleanup);

beforeAll(async () => {
  await loadLexicon(STORY_LEXICON_KEY);
});

function rackIds(letters: string): string {
  const used = new Set<number>();
  return [...letters]
    .map((symbol) => {
      const match = TILES.find(
        (tile) =>
          tile.symbol === (symbol === '?' ? BLANK : symbol) &&
          !used.has(tile.id)
      );
      if (match === undefined) throw new Error(`missing ${symbol}`);
      used.add(match.id);
      return String(match.id);
    })
    .join(',');
}

test('wordTilesCompanion.suggest uses hand to suggest high-value placements and progressive steps', () => {
  const position = encodePosition(newPosition(2, STORY_LEXICON_KEY));
  expect(wordTilesCompanion.suggest(position, null)).toBeNull();
  const suggestion = wordTilesCompanion.suggest(position, rackIds('RETAINS'));
  expect(suggestion).not.toBeNull();
  expect(suggestion?.action.startsWith('play:')).toBe(true);
  expect(suggestion?.steps).toHaveLength(2);
  expect(suggestion?.steps[0]).toContain('50-point bonus');
  expect(suggestion?.label).toContain('(');
});

test('wordTilesCompanion.review grades bingos, passes, and exposes word* tableScript topics', () => {
  const pos0 = newPosition(2, STORY_LEXICON_KEY);
  const start = encodePosition(pos0);
  const boardAfterBingo =
    pos0.board.slice(0, 108) + 'RETAINS' + pos0.board.slice(115);
  const afterBingo = encodePosition({
    ...pos0,
    board: boardAfterBingo,
    turn: 1,
    scores: [76, 0],
    racks: [7, 7],
    bag: 79,
  });
  const afterPass = encodePosition({
    ...pos0,
    board: boardAfterBingo,
    turn: 0,
    scoreless: 1,
    scores: [76, 0],
    racks: [7, 7],
    bag: 79,
  });
  const reviewer = wordTilesCompanion.review({
    viewer: 'white',
    moves: [
      {
        action: 'play:e8R.f8E.g8T.h8A.i8I.j8N.k8S',
        label: 'RETAINS',
        before: start,
        after: afterBingo,
      },
      {
        action: 'pass',
        label: 'Pass',
        before: afterBingo,
        after: afterPass,
      },
    ],
  });
  expect(reviewer.think()).toBe(true);
  const v1 = reviewer.next();
  const v2 = reviewer.next();
  expect(v1?.grade).toBe('brilliant');
  expect(v1?.remarks[0]?.topic).toBe('wordStart');
  expect(v2?.grade).toBe('inaccuracy');
  expect(v2?.remarks[0]?.topic).toBe('wordStall');
  expect(wordTilesCompanion.greet({}).topic).toBe('wordStart');
  expect(wordTilesCompanion.outlook(start, 'white').topic).toBe('wordStart');
});

test('WordTileBoard highlights props.suggested placements on empty squares', () => {
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 1024, height: 800 }}>
        <WordTilesBoardView
          position={encodePosition(newPosition(2, STORY_LEXICON_KEY))}
          orientation="white"
          interactive
          sound={false}
          syncKey={0}
          testId="suggested-board"
          setup={null}
          hand={rackIds('CATDOGS')}
          committed={[]}
          commitment={null}
          suggested="play:g8C.h8A.i8T"
          onAction={() => undefined}
          lexicon={STORY_LEXICON}
          onRetryLexicon={() => undefined}
          random={() => 0.5}
        />
      </TaskContext>
    </ClockProvider>
  ));
  expect(
    view.getByTestId('suggested-board-cell-g8').getAttribute('data-suggested')
  ).toBe('true');
  expect(
    view.getByTestId('suggested-board-cell-h8').getAttribute('data-suggested')
  ).toBe('true');
  expect(
    view.getByTestId('suggested-board-cell-i8').getAttribute('data-suggested')
  ).toBe('true');
  expect(
    view.getByTestId('suggested-board-cell-a1').getAttribute('data-suggested')
  ).toBeNull();
});

test('WordTilesStudy mounts solo practice and Hint highlights suggested squares', () => {
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'study'} random={() => 0.2}>
        <TaskContext scope="content">
          <WordTilesStudy
            position={encodePosition(newPosition(2, STORY_LEXICON_KEY))}
            onExit={() => undefined}
          />
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  fireEvent.click(view.getByTestId('word-tiles-study-hint'));
  const suggested = view.container.querySelectorAll('[data-suggested="true"]');
  expect(suggested.length).toBeGreaterThanOrEqual(2);
});
