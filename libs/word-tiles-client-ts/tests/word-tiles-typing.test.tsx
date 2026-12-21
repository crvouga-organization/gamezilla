import { afterEach, expect, test } from 'bun:test';
import { WordTilesBoardView } from '@libs/word-tiles-client-ts/word-tiles-board-view';
import {
  CAT_AND_TOE,
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from '@libs/word-tiles-client-ts/word-tiles-board-view.example';
import {
  candidateProposal,
  newCandidate,
} from '@libs/word-tiles-client-ts/word-tiles-candidate';
import {
  backspaceTypedTile,
  toggleCursorAt,
  typeLetterOnBoard,
} from '@libs/word-tiles-client-ts/word-tiles-typing';
import { parseCell } from '@libs/word-tiles-shared-ts/word-tiles-board';
import {
  encodePosition,
  newPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent } from '@solidjs/testing-library';

afterEach(cleanup);

const START = encodePosition(newPosition(2, STORY_LEXICON_KEY));
const MID_GAME = encodePosition({
  ...newPosition(2, STORY_LEXICON_KEY),
  board: CAT_AND_TOE,
  scores: [10, 4],
  bag: 81,
});
const RACK = '11,0,82,98,25,77,69';

test('toggles across and down cursor on empty squares and ignores occupied squares', () => {
  const g8 = present(parseCell('g8'), 'g8');
  const h8 = present(parseCell('h8'), 'h8');
  const first = toggleCursorAt(null, g8, '.'.repeat(225));
  expect(first).toEqual({ cell: g8, direction: 'across' });
  expect(toggleCursorAt(first, g8, '.'.repeat(225))).toEqual({
    cell: g8,
    direction: 'down',
  });
  expect(toggleCursorAt(first, h8, CAT_AND_TOE)).toEqual(first);
});

test('types letters across, auto-assigns blank with Shift, and backspaces cleanly', () => {
  const g8 = present(parseCell('g8'), 'g8');
  const h8 = present(parseCell('h8'), 'h8');
  const i8 = present(parseCell('i8'), 'i8');
  let candidate = newCandidate(START, RACK);
  let cursor = toggleCursorAt(null, g8, '.'.repeat(225));

  const r1 = present(
    typeLetterOnBoard({
      candidate,
      cursor,
      focusedCell: g8,
      letter: 'C',
      preferBlank: false,
    }),
    'type C'
  );
  candidate = r1.candidate;
  cursor = r1.cursor;
  expect(cursor).toEqual({ cell: h8, direction: 'across' });

  const r2 = present(
    typeLetterOnBoard({
      candidate,
      cursor,
      focusedCell: h8,
      letter: 'A',
      preferBlank: true,
    }),
    'type blank A'
  );
  candidate = r2.candidate;
  cursor = r2.cursor;
  expect(cursor).toEqual({ cell: i8, direction: 'across' });
  expect(candidateProposal(candidate)).toBe('play:g8=11.h8=98A');

  const r3 = present(backspaceTypedTile(candidate, cursor), 'backspace');
  expect(r3.cursor).toEqual({ cell: h8, direction: 'across' });
  expect(candidateProposal(r3.candidate)).toBe('play:g8=11');
});

test('skips committed tiles along the typing direction', () => {
  const f8 = present(parseCell('f8'), 'f8');
  const j8 = present(parseCell('j8'), 'j8');
  const candidate = newCandidate(MID_GAME, RACK);
  const cursor = toggleCursorAt(null, f8, CAT_AND_TOE);
  const placed = present(
    typeLetterOnBoard({
      candidate,
      cursor,
      focusedCell: f8,
      letter: 'S',
      preferBlank: false,
    }),
    'type S at f8'
  );
  expect(placed.cursor).toEqual({ cell: j8, direction: 'across' });
});

test('board accepts direct keyboard typing with directional cursor, backspace, and Enter submit', () => {
  const submitted: string[] = [];
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <WordTilesBoardView
          position={START}
          hand={RACK}
          orientation="white"
          interactive
          sound={false}
          syncKey={0}
          onAction={(action) => submitted.push(action)}
          setup={null}
          committed={[]}
          commitment={null}
          testId="wt"
          lexicon={STORY_LEXICON}
          onRetryLexicon={() => undefined}
          random={() => 0.5}
        />
      </TaskContext>
    </ClockProvider>
  ));

  const g8 = view.getByTestId('wt-cell-g8');
  fireEvent.click(g8);
  expect(g8.getAttribute('data-cursor')).toBe('across');

  fireEvent.click(g8);
  expect(g8.getAttribute('data-cursor')).toBe('down');

  fireEvent.keyDown(g8, { key: ' ' });
  expect(g8.getAttribute('data-cursor')).toBe('across');

  fireEvent.keyDown(g8, { key: ' ', repeat: true });
  expect(g8.getAttribute('data-cursor')).toBe('across');
  fireEvent.keyDown(g8, { key: 'c', isComposing: true });
  expect(g8.getAttribute('data-state')).toBe('empty');
  fireEvent.keyDown(g8, { key: 'c' });
  fireEvent.keyDown(view.getByTestId('wt-cell-h8'), { key: 'a' });
  fireEvent.keyDown(view.getByTestId('wt-cell-i8'), { key: 't' });
  expect(view.getByTestId('wt-status').textContent).toContain(
    'CAT 5 × 2 = 10 points'
  );

  fireEvent.keyDown(view.getByTestId('wt-cell-j8'), { key: 'Backspace' });
  expect(view.getByTestId('wt-cell-i8').getAttribute('data-state')).toBe(
    'empty'
  );
  expect(view.getByTestId('wt-cell-i8').getAttribute('data-cursor')).toBe(
    'across'
  );

  fireEvent.keyDown(view.getByTestId('wt-cell-i8'), { key: 't' });
  fireEvent.keyDown(view.getByTestId('wt-cell-j8'), { key: 'Enter' });
  fireEvent.keyDown(view.getByTestId('wt-cell-j8'), {
    key: 'Enter',
    repeat: true,
  });
  expect(submitted).toEqual(['play:g8=11.h8=0.i8=82']);
});
