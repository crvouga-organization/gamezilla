import { expect, test } from 'bun:test';
import {
  CAT_AND_TOE,
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from '@product/word-tiles-client/word-tiles-board-view.example';
import { WordTilesPuzzlePlayerView } from '@product/word-tiles-client/word-tiles-puzzle-player-view';
import { encodePuzzle } from '@product/word-tiles-shared/word-tiles-puzzle';
import { RULESET } from '@product/word-tiles-shared/word-tiles-ruleset';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { IdProvider } from '@platform/uuid-client/solid';
import { fireEvent } from '@solidjs/testing-library';

function renderPuzzlePlayer() {
  const { clock, timers } = createHarnessClock();
  return render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'puzzle'} random={() => 0.5}>
        <TaskContext>
          <WordTilesPuzzlePlayerView
            definition={encodePuzzle({
              ruleset: RULESET.id,
              lexicon: STORY_LEXICON_KEY,
              board: CAT_AND_TOE,
              rack: 'AEST?RN',
              target: 20,
            })}
            state={JSON.stringify({ v: 1, played: null, score: null })}
            disabled={false}
            lexicon={STORY_LEXICON}
            onAction={() => undefined}
            onRetryLexicon={() => undefined}
            onReturnToLibrary={() => undefined}
          />
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
}

// regression: word-tiles-puzzle-detached-bonus-context
test('AEST?RN at j8 explains the covered triple-letter square beside the rack', () => {
  const view = renderPuzzlePlayer();
  const bonus = () => view.getByTestId('word-tiles-puzzle-bonus');
  expect(bonus().textContent).toContain('2L/3L');
  fireEvent.click(view.getByTestId('word-tiles-puzzle-rack-98'));
  view.getByTestId('word-tiles-puzzle-cell-j8').focus();
  fireEvent.click(view.getByTestId('word-tiles-puzzle-cell-j8'));
  // regression: word-tiles-blank-assignment-context
  expect(
    view.getByRole('dialog', { name: 'Choose the letter your blank plays' })
  ).toBeTruthy();
  expect(
    view.getByTestId('word-tiles-puzzle-blank-context').textContent
  ).toContain('Blank at j8');
  expect(
    view.getByTestId('word-tiles-puzzle-blank-context').textContent
  ).toContain('Target: 20 points');
  expect(document.activeElement).toBe(
    view.getByTestId('word-tiles-puzzle-blank-A')
  );
  // regression: word-tiles-blank-duplicate-instruction
  expect(
    view.getAllByText(/^Choose the letter your blank plays\.?$/)
  ).toHaveLength(1);
  fireEvent.click(view.getByTestId('word-tiles-puzzle-blank-S'));
  expect(document.activeElement).toBe(
    view.getByTestId('word-tiles-puzzle-cell-j8')
  );
  // regression: word-tiles-puzzle-preview-shortfall
  expect(view.getByTestId('word-tiles-puzzle-shortfall').textContent).toContain(
    '15 more points'
  );
  expect(bonus().textContent).toContain('j8: 3L triples this letter');
  expect(bonus().textContent).toContain('Blank tiles score 0');
  expect(view.getByTestId('word-tiles-puzzle-cell-j8').textContent).toContain(
    'S'
  );
  const rack = view.getByTestId('word-tiles-puzzle-rack');
  const board = view.getByTestId('word-tiles-puzzle');
  expect(board.compareDocumentPosition(bonus()) & 4).toBe(4);
  expect(bonus().compareDocumentPosition(rack) & 4).toBe(4);
  fireEvent.click(view.getByTestId('word-tiles-puzzle-rack-98'));
  expect(bonus().textContent).toContain('2L/3L');
  expect(bonus().textContent).not.toContain('j8:');
  fireEvent.click(view.getByRole('button', { name: 'S, 1 points' }));
  fireEvent.click(view.getByTestId('word-tiles-puzzle-cell-j8'));
  expect(bonus().textContent).toBe('j8: 3L triples this letter.');
});
