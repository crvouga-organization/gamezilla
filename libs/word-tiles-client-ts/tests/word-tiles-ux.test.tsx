import { afterEach, expect, test } from 'bun:test';
import { WordTilesBoardView } from '@libs/word-tiles-client-ts/word-tiles-board-view';
import {
  STORY_LEXICON,
  STORY_LEXICON_KEY,
} from '@libs/word-tiles-client-ts/word-tiles-board-view.example';
import { WordTilesPuzzlePlayerView } from '@libs/word-tiles-client-ts/word-tiles-puzzle-player-view';
import {
  EMPTY_BOARD,
  encodePosition,
  newPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import { encodePuzzle } from '@libs/word-tiles-shared-ts/word-tiles-puzzle';
import { BLANK, TILES } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { GameCuePortProvider } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import { cleanup, fireEvent } from '@solidjs/testing-library';

afterEach(cleanup);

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

function mountBoard(letters: string) {
  const { clock, timers } = createHarnessClock();
  const actions: string[] = [];
  const gameCues: GameCue[] = [];
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <GameCuePortProvider port={{ play: (cue) => gameCues.push(cue) }}>
        <TaskContext viewport={{ width: 1024, height: 800 }}>
          <WordTilesBoardView
            position={encodePosition(newPosition(2, STORY_LEXICON_KEY))}
            orientation="white"
            interactive
            sound
            syncKey={0}
            testId="ux-board"
            setup={null}
            hand={rackIds(letters)}
            committed={[]}
            commitment={null}
            onAction={(action) => actions.push(action)}
            lexicon={STORY_LEXICON}
            onRetryLexicon={() => undefined}
            random={() => 0.5}
          />
        </TaskContext>
      </GameCuePortProvider>
    </ClockProvider>
  ));
  return { view, actions, gameCues };
}

test('direct keyboard typing sets cursor, toggles direction, places letters & wildcards, backspaces, and submits', () => {
  const { view, actions, gameCues } = mountBoard('CA?DOGS');
  const h8 = view.getByTestId('ux-board-cell-h8');
  fireEvent.click(h8);
  expect(h8.getAttribute('data-cursor')).toBe('across');
  fireEvent.click(h8);
  expect(h8.getAttribute('data-cursor')).toBe('down');
  fireEvent.click(h8);
  expect(h8.getAttribute('data-cursor')).toBe('across');
  fireEvent.keyDown(h8, { key: 'c' });
  fireEvent.keyDown(view.getByTestId('ux-board-cell-i8'), { key: 'a' });
  fireEvent.keyDown(view.getByTestId('ux-board-cell-j8'), { key: 'd' });
  expect(h8.getAttribute('data-letter')).toBe('C');
  expect(view.getByTestId('ux-board-cell-i8').getAttribute('data-letter')).toBe(
    'A'
  );
  expect(view.getByTestId('ux-board-cell-j8').getAttribute('data-letter')).toBe(
    'D'
  );
  expect(gameCues.filter((c) => c === 'tile-place')).toHaveLength(3);
  fireEvent.keyDown(view.getByTestId('ux-board-cell-k8'), { key: 'Backspace' });
  expect(view.getByTestId('ux-board-cell-j8').getAttribute('data-state')).toBe(
    'empty'
  );
  fireEvent.keyDown(view.getByTestId('ux-board-cell-j8'), { key: 't' });
  expect(view.getByTestId('ux-board-cell-j8').getAttribute('data-blank')).toBe(
    'true'
  );
  expect(view.getByTestId('ux-board-live-badge').textContent).toContain('CAT');
  fireEvent.keyDown(view.getByTestId('ux-board-cell-k8'), { key: 'Enter' });
  expect(actions).toHaveLength(1);
});

test('typing question mark opens the blank letter picker at the cursor', () => {
  const { view } = mountBoard('CA?DOGS');
  const h8 = view.getByTestId('ux-board-cell-h8');
  fireEvent.click(h8);
  fireEvent.keyDown(h8, { key: '?' });
  expect(view.getByTestId('ux-board-blank-E')).not.toBeNull();
});

test('surfaced recall and shuffle play distinct cues in both match and puzzle views', () => {
  const { view, gameCues } = mountBoard('CATDOGS');
  fireEvent.click(view.getByTestId('ux-board-cell-h8'));
  fireEvent.keyDown(view.getByTestId('ux-board-cell-h8'), { key: 'c' });
  fireEvent.keyDown(view.getByTestId('ux-board-cell-i8'), { key: 'a' });
  fireEvent.click(view.getByTestId('ux-board-recall'));
  expect(gameCues).toContain('card-deal');
  fireEvent.click(view.getByTestId('ux-board-shuffle'));
  expect(gameCues.filter((c) => c === 'card-deal')).toHaveLength(2);

  const { clock, timers } = createHarnessClock();
  const puzzleCues: GameCue[] = [];
  const puzzle = encodePuzzle({
    ruleset: 'r1',
    lexicon: STORY_LEXICON_KEY,
    board: EMPTY_BOARD,
    rack: 'CATDOGS',
    target: 50,
  });
  const pv = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'puzzle'} random={() => 0.5}>
        <GameCuePortProvider port={{ play: (cue) => puzzleCues.push(cue) }}>
          <TaskContext scope="content">
            <WordTilesPuzzlePlayerView
              definition={puzzle}
              state={JSON.stringify({ v: 1, played: null, score: null })}
              disabled={false}
              lexicon={STORY_LEXICON}
              onRetryLexicon={() => undefined}
              onAction={() => undefined}
              onReturnToLibrary={() => undefined}
            />
          </TaskContext>
        </GameCuePortProvider>
      </IdProvider>
    </ClockProvider>
  ));
  expect(pv.getByTestId('word-tiles-puzzle-recall')).not.toBeNull();
  expect(pv.getByTestId('word-tiles-puzzle-shuffle')).not.toBeNull();
  fireEvent.click(pv.getByTestId('word-tiles-puzzle-cell-h8'));
  fireEvent.keyDown(pv.getByTestId('word-tiles-puzzle-cell-h8'), { key: 'c' });
  fireEvent.keyDown(pv.getByTestId('word-tiles-puzzle-cell-i8'), { key: 'a' });
  fireEvent.keyDown(pv.getByTestId('word-tiles-puzzle-cell-j8'), { key: 't' });
  fireEvent.click(pv.getByTestId('word-tiles-puzzle-submit'));
  expect(puzzleCues).toContain('refused');
});
