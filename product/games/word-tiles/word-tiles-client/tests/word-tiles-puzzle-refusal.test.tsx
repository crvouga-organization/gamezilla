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

// regression: word-tiles-puzzle-refusal-unemphasized
test('TOEEA is a grouped refusal with recall restoring the retained rack', () => {
  const moves: string[] = [];
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'puzzle'} random={() => 0.5}>
        <TaskContext scope="content">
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
            onAction={(action) => moves.push(action)}
            onRetryLexicon={() => undefined}
            onReturnToLibrary={() => undefined}
          />
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  for (const [tile, cell] of [
    ['17', 'i11'],
    ['0', 'i12'],
  ]) {
    fireEvent.click(view.getByTestId(`word-tiles-puzzle-rack-${tile}`));
    fireEvent.click(view.getByTestId(`word-tiles-puzzle-cell-${cell}`));
  }
  expect(view.getByRole('alert').textContent).toContain(
    'Not in the word list: TOEEA'
  );
  expect(view.getByRole('alert').textContent).toContain('Recall tiles');
  expect(
    view.getByTestId('word-tiles-puzzle-submit').hasAttribute('disabled')
  ).toBe(true);
  fireEvent.click(view.getByTestId('word-tiles-puzzle-rack-17'));
  fireEvent.click(view.getByTestId('word-tiles-puzzle-rack-0'));
  expect(view.queryByRole('alert')).toBeNull();
  expect(
    view.getByTestId('word-tiles-puzzle-rack-17').hasAttribute('disabled')
  ).toBe(false);
  expect(
    view.getByTestId('word-tiles-puzzle-rack-0').hasAttribute('disabled')
  ).toBe(false);
  expect(moves).toEqual([]);
});
