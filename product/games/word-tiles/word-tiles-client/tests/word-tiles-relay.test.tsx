import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import type { PuzzlePackPlayerProps } from '@product/game-puzzle-client/puzzle-packs-client';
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
  wordTilesPuzzlePacks,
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
  loading: LexiconState,
  context?: PuzzlePackPlayerProps['context']
) {
  const { clock, timers } = createHarnessClock();
  const [state, setState] = createSignal(initial);
  const [status, setStatus] = createSignal(loading);
  const actions: string[] = [];
  const play = (action: string) => {
    actions.push(action);
    const next = wordTilesPuzzlePacks.rules.apply(definition, state(), action);
    if (!next.accepted) throw new Error(action);
    setState(next.state);
  };
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'relay'} random={() => 0.5}>
        <TaskContext scope="content">
          <WordTilesPuzzlePlayerView
            definition={definition}
            context={context}
            state={state()}
            disabled={false}
            lexicon={status()}
            onAction={play}
            onRetryLexicon={() => undefined}
            onReturnToLibrary={() => actions.push('library')}
          />
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  return { view, state, setState, setStatus, actions };
}

test('a damaged relay shows a working exit after the list loads without replacing the saved attempt', async () => {
  const puzzle = wordTilesSeedPacks[0]?.puzzles[0];
  if (!puzzle) throw new Error('Missing opening relay');
  const damaged = JSON.stringify({ v: 2, plays: ['not a move'] });
  const { view, state, setStatus, actions, setState } = renderRelay(
    puzzle.definition,
    damaged,
    { status: 'loading' }
  );
  expect(view.queryByTestId('word-tiles-relay-unreadable')).toBeNull();
  setStatus({
    status: 'ready',
    lexicon: await loadLexicon(DEFAULT_LEXICON_KEY),
  });
  flush();
  expect(view.getByRole('alert').textContent).toContain(
    'This attempt is kept.'
  );
  for (const id of [
    'word-tiles-puzzle-submit',
    'word-tiles-puzzle-recall',
    'word-tiles-puzzle-cell-h8',
    'relay-score',
  ])
    expect(view.queryByTestId(id)).toBeNull();
  expect(actions).toEqual([]);
  fireEvent.click(view.getByRole('button', { name: 'Puzzle library' }));
  expect(actions).toEqual(['library']);
  expect(state()).toBe(damaged);
  setState(JSON.stringify({ v: 2, plays: puzzle.witness.slice(0, 1) }));
  flush();
  expect(view.queryByTestId('word-tiles-relay-unreadable')).toBeNull();
  expect(view.getByTestId('relay-score').textContent).toContain('Rack 2 of 3');
  expect(view.getByTestId('word-tiles-puzzle-cell-h8')).toBeInTheDocument();
  expect(actions).toEqual(['library']);
});

test('a damaged saved relay keeps the exact pack route and never sends a play or a restart', async () => {
  const pack: string[] = [];
  const { view, actions, state } = renderRelay(
    wordTilesSeedPacks[0]?.puzzles[0]?.definition ?? '',
    '{}',
    { status: 'ready', lexicon: await loadLexicon(DEFAULT_LEXICON_KEY) },
    {
      kind: 'pack',
      shellOffersWayOn: true,
      onOpenPack: () => pack.push('opened'),
    }
  );
  expect(view.queryByRole('button', { name: 'Puzzle library' })).toBeNull();
  expect(pack).toEqual([]);
  fireEvent.click(view.getByRole('button', { name: 'Pack overview' }));
  expect(pack).toEqual(['opened']);
  expect(state()).toBe('{}');
  expect(actions).toEqual([]);
});

test('relay recovery names the host action when the shell owns navigation', async () => {
  const lexicon = await loadLexicon(DEFAULT_LEXICON_KEY);
  for (const kind of ['playtest', 'pack'] as const) {
    const { view, state, actions } = renderRelay(
      wordTilesSeedPacks[0]?.puzzles[0]?.definition ?? '',
      '{}',
      { status: 'ready', lexicon },
      { kind, shellOffersWayOn: true }
    );
    expect(view.getByRole('alert').textContent).toContain(
      kind === 'playtest' ? 'Go back to the builder' : 'Open Progress'
    );
    expect(view.queryByRole('button', { name: 'Puzzle library' })).toBeNull();
    expect(state()).toBe('{}');
    expect(actions).toEqual([]);
    view.unmount();
  }
});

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
  const start = wordTilesPuzzlePacks.rules.initial(puzzle.definition);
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
  const start = wordTilesPuzzlePacks.rules.initial(puzzle.definition);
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
