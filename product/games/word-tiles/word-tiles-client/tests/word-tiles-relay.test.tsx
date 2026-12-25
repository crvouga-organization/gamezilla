import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import type { LexiconState } from '@product/word-tiles-client/use-word-tiles-lexicon';
import { WordTilesPuzzlePlayerView } from '@product/word-tiles-client/word-tiles-puzzle-player-view';
import {
  DEFAULT_LEXICON_KEY,
  loadLexicon,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import {
  decodePuzzle,
  encodePuzzle,
  rackTileIds,
  wordTilesPuzzleContent,
} from '@product/word-tiles-shared/word-tiles-puzzle';
import { wordTilesSeedPacks } from '@product/word-tiles-shared/word-tiles-seed-packs';
import { fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

async function resume(target: number) {
  const lexicon = await loadLexicon(DEFAULT_LEXICON_KEY);
  const puzzle = wordTilesSeedPacks[0]?.puzzles[0];
  const read = decodePuzzle(puzzle?.definition ?? '');
  if (!read.valid || !puzzle) throw new Error('Missing opening relay');
  const definition = encodePuzzle({ ...read.value, target });
  return renderRelay(
    definition,
    JSON.stringify({ v: 2, plays: puzzle.witness.slice(0, 2) }),
    { status: 'ready', lexicon }
  ).view;
}

function renderRelay(
  definition: string,
  initial: string,
  loading: LexiconState
) {
  const { clock, timers } = createHarnessClock();
  const [state, setState] = createSignal(initial);
  const [status, setStatus] = createSignal(loading);
  const play = (action: string) => {
    const next = wordTilesPuzzleContent.rules.apply(
      definition,
      state(),
      action
    );
    if (!next.accepted) throw new Error(action);
    setState(next.state);
  };
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'relay'} random={() => 0.5}>
        <TaskContext scope="content">
          <WordTilesPuzzlePlayerView
            definition={definition}
            state={state()}
            disabled={false}
            lexicon={status()}
            onAction={play}
            onRetryLexicon={() => undefined}
            onReturnToLibrary={() => undefined}
          />
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  return { view, state, setStatus };
}

test('a resumed relay previews a win and shows the scoring history', async () => {
  const view = await resume(21);
  expect(view.getByTestId('relay-score').textContent).toContain('14 / 21');
  fireEvent.click(view.getByTestId('word-tiles-puzzle-rack-76'));
  fireEvent.click(view.getByTestId('word-tiles-puzzle-cell-j8'));
  expect(view.getByTestId('word-tiles-puzzle-shortfall').textContent).toContain(
    'finish with 22'
  );
  fireEvent.click(view.getByTestId('word-tiles-puzzle-submit'));
  flush();
  expect(view.getByTestId('relay-score').textContent).toContain('Relay solved');
  expect(view.getByText(/CAT 5 × 2/)).toBeTruthy();
  expect(view.queryByTestId('word-tiles-puzzle-submit')).toBeNull();
});

test('a short finish can rewind twice, restoring the earlier board and rack', async () => {
  const view = await resume(30);
  const cell = (id: string) => view.getByTestId('word-tiles-puzzle-cell-' + id);
  fireEvent.click(view.getByTestId('word-tiles-puzzle-rack-76'));
  fireEvent.click(cell('j8'));
  fireEvent.click(view.getByTestId('word-tiles-puzzle-submit'));
  flush();
  expect(view.getByTestId('relay-score').textContent).toContain('8 short');
  for (const id of ['j8', 'i9']) {
    fireEvent.click(view.getByRole('button', { name: 'Undo play' }));
    flush();
    expect(cell(id).getAttribute('data-state')).toBe('empty');
  }
  expect(view.getByTestId('relay-score').textContent).toContain('10 / 30');
  expect(view.getByTestId('word-tiles-puzzle-rack-59')).toBeTruthy();
});

test('the opening relay keeps the rack visible while loading and enables scoring when the pinned list arrives', async () => {
  const puzzle = wordTilesSeedPacks[0]?.puzzles[0];
  if (!puzzle) throw new Error('Missing opening relay');
  const start = wordTilesPuzzleContent.rules.initial(puzzle.definition);
  if (!start.accepted)
    throw new Error('The opening relay must start before loading');
  const { view, state, setStatus } = renderRelay(
    puzzle.definition,
    start.state,
    { status: 'loading' }
  );
  flush();
  expect(screen.getByRole('status').textContent).toContain(
    'Loading the word list'
  );
  expect(view.getByTestId('word-tiles-puzzle-rack')).toBeTruthy();
  expect(view.queryByTestId('relay-score')).toBeNull();
  fireEvent.click(view.getByTestId('word-tiles-puzzle-submit'));
  expect(state()).toBe(start.state);
  const lexicon = await loadLexicon(DEFAULT_LEXICON_KEY);
  setStatus({ status: 'ready', lexicon });
  flush();
  expect(screen.queryByText(/Loading the word list/)).toBeNull();
  expect(view.getByTestId('relay-score').textContent).toContain('Rack 1 of 3');
  for (const [index, tile] of rackTileIds('CAT').entries()) {
    fireEvent.click(view.getByTestId('word-tiles-puzzle-rack-' + tile));
    fireEvent.click(
      view.getByTestId('word-tiles-puzzle-cell-' + 'ghi'.charAt(index) + '8')
    );
  }
  fireEvent.click(view.getByTestId('word-tiles-puzzle-submit'));
  flush();
  expect(view.getByTestId('relay-score').textContent).toContain(
    'Rack 2 of 3 · 10 / 21'
  );
});

// regression: word-tiles-relay-crowded-interface
test('the opening rack shows its score and what is next without a rules line crowding the board', async () => {
  const puzzle = wordTilesSeedPacks[0]?.puzzles[0];
  if (!puzzle) throw new Error('Missing opening relay');
  const start = wordTilesPuzzleContent.rules.initial(puzzle.definition);
  if (!start.accepted) throw new Error('The opening relay must start');
  const lexicon = await loadLexicon(DEFAULT_LEXICON_KEY);
  const { view } = renderRelay(puzzle.definition, start.state, {
    status: 'ready',
    lexicon,
  });
  flush();
  expect(view.getByTestId('relay-score').textContent).toContain('Rack 1 of 3');
  expect(view.getByText(/^Up next · /)).toBeTruthy();
  expect(view.queryByText(/Play once per rack/)).toBeNull();
});
