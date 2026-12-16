import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  planSokobanTransitionCues,
  SokobanPlayerView as SokobanPlayer,
} from '@libs/sokoban-client-ts/sokoban-player';
import { relayStepCues } from '@libs/sokoban-client-ts/sokoban-relay-board';
import { useSokobanWords } from '@libs/sokoban-client-ts/use-sokoban-words';
import {
  readDepot,
  shifts,
  startFrame,
  stepRelay,
} from '@libs/sokoban-shared-ts/relay-rules';
import { decodeSokobanBoard } from '@libs/sokoban-shared-ts/sokoban-definition';
import { decodeSokobanPosition } from '@libs/sokoban-shared-ts/sokoban-position';
import { sokobanPuzzleContent } from '@libs/sokoban-shared-ts/sokoban-puzzle-content';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createSokobanTiles } from '@pkgs/sokoban-board-client-ts/testing';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const CORNER = JSON.stringify({
  format: 1,
  rows: ['######', '# $@.#', '#    #', '######'],
});

function sokobanFixture(definition = CORNER) {
  const initial = sokobanPuzzleContent.rules.initial(definition);
  if (!initial.accepted) throw new Error('Invalid board');
  const [state, setState] = createSignal(initial.state);
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <SokobanPlayer
          onReturnToLibrary={() => undefined}
          definition={definition}
          state={state()}
          disabled={false}
          onAction={(action) => {
            const next = sokobanPuzzleContent.rules.apply(
              definition,
              state(),
              action
            );
            if (!next.accepted) throw new Error('Refused');
            setState(next.state);
          }}
        />
      </ThemeProvider>
    </ClockProvider>
  ));
  return { view, state, setState, start: initial.state };
}

test('deadlock banner appears when stuck and clears on undo', () => {
  const f = sokobanFixture();
  try {
    const board = f.view.getByTestId('sokoban-board');
    expect(f.view.queryByTestId('sokoban-deadlock')).toBeNull();

    fireEvent.keyDown(board, { key: 'ArrowLeft' });
    flush();
    const cornered = f.state();
    const deadlock = f.view.getByTestId('sokoban-deadlock');
    expect(deadlock.textContent).toContain('Undo');

    f.setState(f.start);
    flush();
    expect(f.view.queryByTestId('sokoban-deadlock')).toBeNull();

    f.setState(cornered);
    flush();
    expect(f.view.queryByTestId('sokoban-deadlock')).not.toBeNull();
  } finally {
    f.view.unmount();
  }
});

test('transition cue planner handles deadlock entry, undo, and redo pitches', () => {
  const f = sokobanFixture();
  f.view.unmount();
  const decodedBoard = decodeSokobanBoard(CORNER);
  if (!decodedBoard.valid) throw new Error('Invalid corner board');
  const startPos = decodeSokobanPosition(decodedBoard.value, f.start);
  const stuckState = sokobanPuzzleContent.rules.apply(CORNER, f.start, 'l');
  if (!startPos.valid || !stuckState.accepted) throw new Error('Invalid setup');
  const stuckPos = decodeSokobanPosition(decodedBoard.value, stuckState.state);
  if (!stuckPos.valid) throw new Error('Invalid stuck pos');

  const undoneKeys: string[] = [];
  expect(
    planSokobanTransitionCues(undoneKeys, {
      prevPos: startPos.value,
      pos: stuckPos.value,
      source: 'manual',
      wasDeadlocked: 'no',
      nowDeadlocked: 'yes',
    })
  ).toEqual([{ cue: 'path-cut', playbackRate: 0.9 }]);
  expect(
    planSokobanTransitionCues(undoneKeys, {
      prevPos: stuckPos.value,
      pos: startPos.value,
      source: 'external',
      wasDeadlocked: 'yes',
      nowDeadlocked: 'no',
    })
  ).toEqual([{ cue: 'select', playbackRate: 0.85 }]);
  expect(
    planSokobanTransitionCues(undoneKeys, {
      prevPos: startPos.value,
      pos: stuckPos.value,
      source: 'external',
      wasDeadlocked: 'no',
      nowDeadlocked: 'yes',
    })
  ).toEqual([
    { cue: 'select', playbackRate: 1.15 },
    { cue: 'path-cut', playbackRate: 0.9 },
  ]);
});

test('data-facing appears only on the single worker tile and preserves crate/empty reuse', () => {
  const f = sokobanFixture();
  try {
    const board = f.view.getByTestId('sokoban-board');
    expect(board.querySelectorAll('[data-facing]')).toHaveLength(1);
    expect(
      board.querySelector('[data-facing]')?.getAttribute('data-facing')
    ).toBe('down');
    fireEvent.keyDown(board, { key: 'ArrowLeft' });
    flush();
    expect(board.querySelectorAll('[data-facing]')).toHaveLength(1);
    expect(
      board.querySelector('[data-facing]')?.getAttribute('data-facing')
    ).toBe('left');
    fireEvent.keyDown(board, { key: 'ArrowDown' });
    flush();
    expect(board.querySelectorAll('[data-facing]')).toHaveLength(1);
    expect(
      board.querySelector('[data-facing]')?.getAttribute('data-facing')
    ).toBe('down');
  } finally {
    f.view.unmount();
  }

  const decoded = decodeSokobanBoard(
    JSON.stringify({ format: 1, rows: [' @$.'] })
  );
  if (!decoded.valid) throw new Error('Invalid corridor');
  renderWithI18n(() => {
    const tiles = createSokobanTiles(decoded.value, useSokobanWords());
    const right = tiles({ ...decoded.value, facing: 'right' });
    const left = tiles({ ...decoded.value, facing: 'left' });
    expect(left[1]).not.toBe(right[1]);
    expect(left[1]?.facing).toBe('left');
    expect(left[0]).toBe(right[0]);
    expect(left[2]).toBe(right[2]);
    expect(left[3]).toBe(right[3]);
    return null;
  });
});

test('co-op relay emits crate-home before puzzle-solved on the winning push', () => {
  const rows = shifts[0];
  if (!rows) throw new Error('Missing shift');
  const depot = readDepot(rows);
  let frame = startFrame(depot);
  for (const dir of ['right', 'right', 'right'] as const) {
    const next = stepRelay(depot, frame, 0, dir);
    if (!next) throw new Error('Step 0 blocked');
    frame = next;
  }
  for (const dir of ['right', 'right'] as const) {
    const next = stepRelay(depot, frame, 1, dir);
    if (!next) throw new Error('Step 1 blocked');
    frame = next;
  }
  const winning = stepRelay(depot, frame, 1, 'right');
  if (!winning) throw new Error('Winning push blocked');

  expect(relayStepCues(depot, frame, winning)).toEqual([
    'crate-home',
    'puzzle-solved',
  ]);
});

test('warehouse CSS clears transform under both reduced-motion queries', () => {
  const css = readFileSync(
    join(
      import.meta.dirname,
      '../../../pkgs/sokoban-board-client-ts/src/warehouse.module.css'
    ),
    'utf8'
  );
  expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  expect(css).toContain(
    ':global([data-reduced-motion="true"])\n  [data-board-theme="warehouse"][data-swipe]'
  );
  expect(css).toContain('transform: none;');
});
