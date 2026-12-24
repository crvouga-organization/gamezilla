import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { assertProperty } from '@platform/property-shared/assert-property';
import type {
  GameFrameBoardProps,
  GameFrameBoardSession,
} from '@platform/turn-game-shared/game-frame';
import { Observation } from '@platform/ui-evidence-client/testing';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { MultiplayerFrameBoard } from '@product/game-matchmaking-client/multiplayer-frame-board';

import { fireEvent } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import fc from 'fast-check';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  presentationFixture,
} from './multiplayer-presentation-fixture';

function toolBoard(
  board: GameFrameBoardProps
): GameFrameBoardSession<JSX.Element> {
  const [tool, setTool] = createSignal('move');
  return {
    Board: () => (
      <Action
        purpose="primary"
        label={`${board.position}: ${tool()}`}
        run={() => board.onAction(tool())}
      />
    ),
    actions: () => [
      {
        id: 'mode-h',
        intent: 'place-horizontal',
        label: 'Horizontal wall',
        enabled: board.interactive,
        selected: tool() === 'h',
        run: () => setTool('h'),
      },
    ],
    controls: () => (
      <Action purpose="primary" run={() => {}} label="Board options" />
    ),
  };
}

test('matched Quoridor keeps its board and wall tools in the same live session', () => {
  // regression: matched-game-board-session-actions
  let mounts = 0;
  const [position, setPosition] = createSignal('initial');
  const [interactive, setInteractive] = createSignal(true);
  const actions: string[] = [];
  const presentation = presentationFixture(
    frameFixture({
      createBoard: (board) => {
        mounts += 1;
        return toolBoard(board);
      },
    })
  );
  const board = {
    get position() {
      return position();
    },
    get interactive() {
      return interactive();
    },
    testId: 'multiplayer-board',
    onAction: (action: string) => actions.push(action),
    orientation: 'white',
    sound: false,
    viewer: 'white',
    seats: [],
    syncKey: 0,
    setup: null,
    hand: null,
    committed: [],
    commitment: null,
  } satisfies GameFrameBoardProps;
  const view = renderWithI18n(() => (
    <TaskContext scope="content">
      <MultiplayerFrameBoard game={presentation} board={board} />
    </TaskContext>
  ));
  const wall = view.getByTestId('multiplayer-board-mode-h');
  fireEvent.click(wall);
  expect(view.getByTestId('multiplayer-board-mode-h')).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  fireEvent.click(view.getByText('initial: h'));
  expect(actions).toEqual(['h']);
  setPosition('after move');
  flush();
  expect(view.getByText('after move: h')).toBeInTheDocument();
  setInteractive(false);
  flush();
  expect(view.getByTestId('multiplayer-board-mode-h')).toBeDisabled();
  expect(view.getByText('Board options')).toBeInTheDocument();
  expect(mounts).toBe(1);
});

function liveBoard(): GameFrameBoardProps {
  return {
    position: 'live',
    interactive: true,
    testId: 'multiplayer-board',
    onAction: () => undefined,
    orientation: 'white',
    sound: false,
    viewer: 'white',
    seats: [],
    syncKey: 0,
    setup: null,
    hand: null,
    committed: [],
    commitment: null,
  };
}

function showsLiveLineOnlyInStatus(lines: readonly (string | null)[]): void {
  const [line, setLine] = createSignal<string | null>(lines[0] ?? null);
  const heard: (string | null)[] = [];
  const presentation = presentationFixture(
    frameFixture({
      createBoard: () => ({
        Board: () => <Observation testId="arena" />,
        actions: () => [],
        line,
      }),
    })
  );
  const view = renderWithI18n(() => (
    <TaskContext scope="content">
      <MultiplayerFrameBoard
        game={presentation}
        board={liveBoard()}
        onLine={(words) => heard.push(words)}
      />
    </TaskContext>
  ));
  for (const next of lines) {
    setLine(next);
    flush();
    expect(heard.at(-1)).toBe(next);
    if (next !== null) expect(view.queryByText(next)).toBeNull();
  }
  view.unmount();
  expect(heard.at(-1)).toBeNull();
}

test("a matched board's live line goes to the status line, never under the board", () => {
  // regression: matched-board-line-under-board
  assertProperty(
    'matched board line handed to the status line',
    fc.property(
      fc.array(
        fc.option(fc.stringMatching(/^Round [1-9] · [A-Za-z ]{1,12}\.$/), {
          nil: null,
        }),
        { minLength: 1, maxLength: 6 }
      ),
      showsLiveLineOnlyInStatus
    )
  );
});
