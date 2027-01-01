import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameCues } from '@platform/turn-game-shared/game-cue';
import type {
  PuzzlePacks,
  PuzzleRules,
} from '@platform/turn-game-shared/game-puzzle-packs';
import type { PuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  attemptIdOf,
  playedPuzzles,
} from '@product/game-puzzle-client/content-story-attempts.example';
import { shippedEdition } from '@product/game-puzzle-client/content-story-editions.example';
import { StoryPuzzleGame } from '@product/game-puzzle-client/content-story-game.example';
import { PuzzlePackAttemptControls } from '@product/game-puzzle-client/puzzle-pack-attempt-controls';
import { usePuzzlePackAttemptHint } from '@product/game-puzzle-client/puzzle-pack-attempt-hint';
import { PuzzlePackAttemptScreen } from '@product/game-puzzle-client/puzzle-pack-attempt-screen';
import {
  type ContentGame,
  ContentGameProvider,
} from '@product/puzzle-draft-client/game-context';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createMemo, createSignal, flush } from 'solid-js';

afterEach(cleanup);

function unusedMember(): never {
  throw new Error('Unused fixture member');
}

function gameWith(content: Partial<PuzzlePacks>): ContentGame {
  const catalog: PuzzlePacksCatalog = { byId: unusedMember };
  return {
    id: 'puzzle-game',
    title: 'Puzzle game',
    content: {
      get rules(): PuzzleRules {
        return unusedMember();
      },
      rulesVersion: 1,
      history: 'snapshots',
      ...content,
    },
    client: {
      get cues(): GameCues {
        return unusedMember();
      },
      Player: unusedMember,
      frame: { stats: {}, turnStatus: unusedMember },
    },
    catalog,
    section: 'play',
    open: () => undefined,
    back: () => undefined,
  };
}

function Controls(props: {
  board: () => string;
  attempt: () => string;
  state: () => string | undefined;
  locked: () => boolean;
  played: string[];
}) {
  const hint = usePuzzlePackAttemptHint({
    definition: props.board,
    attemptId: props.attempt,
    standing: {
      progress: () => {
        const state = props.state();
        return state === undefined ? null : { state, complete: props.locked() };
      },
      rulesChanged: () => false,
      unreadable: () => false,
    },
    play: (action) => props.played.push(action),
  });
  return (
    <PuzzlePackAttemptControls
      writer={{
        expected: createMemo(() => null),
        pending: () => false,
        error: createMemo<string | null>(() => null),
        execute: () => undefined,
        retry: unusedMember,
      }}
      restart={{
        ask: () => undefined,
        asking: () => false,
        close: () => undefined,
        restart: async () => undefined,
        created: createMemo<string | null>(() => null),
        open: () => undefined,
        replaying: () => false,
        playAgain: async () => undefined,
      }}
      progress={{ complete: false, canUndo: false, canRedo: false }}
      unreadable={false}
      hint={hint}
    />
  );
}

function mount(
  game: ContentGame,
  options: { state?: string | undefined; locked?: boolean } = {}
) {
  const time = createHarnessClock();
  const played: string[] = [];
  const [board, setBoard] = createSignal('board');
  const [attempt, setAttempt] = createSignal('one');
  const [state, setState] = createSignal<string | undefined>(
    'state' in options ? options.state : 'start'
  );
  const [locked, setLocked] = createSignal(options.locked ?? false);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 1440, height: 844 }}>
        <ContentGameProvider value={game}>
          <Controls
            board={board}
            attempt={attempt}
            state={state}
            locked={locked}
            played={played}
          />
        </ContentGameProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { played, setState, setLocked, setBoard, setAttempt };
}

test('a game that can hint offers a hint that plays its next step', () => {
  const asked: string[][] = [];
  const view = mount(
    gameWith({
      hint: (definition, state) => {
        asked.push([definition, state]);
        return 'next-move';
      },
    })
  );
  fireEvent.click(screen.getByTestId('content-hint'));
  expect(asked).toEqual([['board', 'start']]);
  expect(view.played).toEqual(['next-move']);
});

test('a game that cannot hint shows no hint control', () => {
  mount(gameWith({}));
  expect(screen.queryByTestId('content-hint')).toBeNull();
});

test('the hint is unavailable while the puzzle is finished or unreadable', () => {
  const view = mount(gameWith({ hint: () => 'next-move' }), { locked: true });
  const button = screen.getByTestId('content-hint');
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(view.played).toEqual([]);
  view.setLocked(false);
  flush();
  expect(button).toBeEnabled();
});

test('a position with no next step disables the hint until the position changes', () => {
  const view = mount(
    gameWith({
      hint: (_definition, state) => (state === 'start' ? null : 'go'),
    })
  );
  const button = screen.getByTestId('content-hint');
  fireEvent.click(button);
  flush();
  expect(view.played).toEqual([]);
  expect(button).toBeDisabled();
  view.setState('later');
  flush();
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(view.played).toEqual(['go']);
});

test('an unavailable hint belongs only to this attempt, board and continuous position', () => {
  const view = mount(
    gameWith({ hint: (board) => (board === 'board' ? null : 'right') })
  );
  const button = screen.getByTestId('content-hint');
  const unavailable = () => {
    fireEvent.click(button);
    flush();
    expect(button).toBeDisabled();
    expect(view.played).toEqual([]);
  };
  unavailable();
  view.setAttempt('two');
  flush();
  expect(button).toBeEnabled();
  unavailable();
  view.setState('other');
  flush();
  view.setState('start');
  flush();
  expect(button).toBeEnabled();
  unavailable();
  view.setBoard('new-board');
  flush();
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(view.played).toEqual(['right']);
});

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

test('the attempt shows an unavailable hint without saving a move or disabling undo', () => {
  const source = shippedEdition('Count to 5');
  const pack = shippedEdition('First counts').id;
  const attemptId = attemptIdOf(source);
  const time = createHarnessClock();
  const writes: string[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        scope="workspace"
        viewport={{ width: 390, height: 757 }}
        destination={router}
      >
        <StoryPuzzleGame
          play={playedPuzzles([{ source, pack, counts: [0, 2] }])}
          subject={{ kind: 'attempt', attemptId }}
          hint={() => null}
          write={(name) => {
            writes.push(name);
            return undefined;
          }}
        >
          {() => <PuzzlePackAttemptScreen attemptId={attemptId} />}
        </StoryPuzzleGame>
      </TaskContext>
    </ClockProvider>
  ));
  const hint = screen.getByTestId('content-hint');
  fireEvent.click(hint);
  flush();
  expect(screen.getByTestId('content-hint-unavailable')).toBeVisible();
  expect(screen.getByTestId('content-undo')).toBeEnabled();
  expect(hint).toBeDisabled();
  expect(writes).toEqual([]);
});
