import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameFrameBoardSession } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { createQuoridorBoard } from '@product/quoridor-client/quoridor-board';
import {
  quoridorBoardCells,
  withWallPreview,
} from '@product/quoridor-client/quoridor-board-cells';
import { quoridorFrame } from '@product/quoridor-client/quoridor-frame';
import {
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';

import { fireEvent } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

const BOARD: Omit<
  GameBoardProps,
  'position' | 'interactive' | 'testId' | 'onAction'
> = {
  orientation: 'white',
  sound: false,
  syncKey: 0,
  setup: null,
  hand: null,
  committed: [],
  commitment: null,
};

test('an accepted wall clears its preview instead of reporting an overlap', () => {
  // regression: quoridor-accepted-wall-preview
  const [game, setGame] = createSignal(newQuoridor('classic'));
  const { clock, timers } = createHarnessClock();
  let session: GameFrameBoardSession<JSX.Element> | undefined;
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        {(() => {
          session = createQuoridorBoard({
            ...BOARD,
            get position() {
              return encodeQuoridor(game());
            },
            interactive: true,
            testId: 'wall-preview',
            onAction: (action) => {
              const next = playQuoridor(game(), action);
              if (next !== null) setGame(next);
            },
          });
          return session.Board();
        })()}
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(view.getByTestId('wall-preview-coordinates'));
  fireEvent.click(view.getByTestId('wall-preview-mode-h'));
  const anchor = view.getByTestId('wall-preview-action-a1h');
  fireEvent.focus(anchor);
  fireEvent.click(anchor);
  // regression: quoridor-wall-touch-commit
  expect(game().walls).toEqual([]);
  expect(anchor.getAttribute('data-preview-edge-top')).toBe('true');
  fireEvent.click(view.getByTestId('wall-preview-wall-cancel'));
  expect(game().walls).toEqual([]);
  fireEvent.click(anchor);
  fireEvent.click(view.getByTestId('wall-preview-wall-commit'));
  expect(game().walls).toEqual(['a1h']);
  expect(
    view.getByTestId('wall-preview-wall-status').textContent
  ).not.toContain('Overlaps');
  view.unmount();
});

test('outside wall anchors never paint a partial wall preview', () => {
  // regression: quoridor-invalid-wall-preview
  for (const preview of ['i8h', 'i9v']) {
    const cells = withWallPreview(
      quoridorBoardCells(newQuoridor('hill'), 'h', true),
      preview,
      'refused'
    );
    expect(cells.every((cell) => cell.previewEdges?.length === 0)).toBe(true);
  }
});

test('a finished hill game never announces the next player to move', () => {
  // regression: quoridor-finished-editing-clutter
  // regression: quoridor-terminal-turn-indicator
  const game = replayQuoridor('hill', [
    'e2',
    'a4',
    'e8',
    'i4',
    'e3',
    'a3',
    'e7',
    'i3',
    'e4',
    'a2',
    'e6',
    'i2',
    'e5',
  ]);
  const position = encodeQuoridor(game);
  const frame = quoridorFrame(true);
  for (const viewer of [null, 'white', 'black', 'red', 'blue'] as const)
    expect(frame.turnStatus(position, viewer, [], () => null)).toBeNull();
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        {(() => {
          const session = createQuoridorBoard({
            ...BOARD,
            position,
            interactive: true,
            testId: 'finished-hill',
            onAction: () => {
              throw new Error('Finished board must be inert');
            },
          });
          return session.Board();
        })()}
      </TaskContext>
    </ClockProvider>
  ));
  for (const mode of ['move', 'h', 'v'])
    expect(view.queryByTestId(`finished-hill-mode-${mode}`)).toBeNull();
  expect(view.container.textContent).not.toContain('to move');
  view.unmount();
});

test('the turn line names the pawn to move and where yours is heading', () => {
  const classic = encodeQuoridor(newQuoridor('classic'));
  const frame = quoridorFrame(false);
  expect(frame.turnStatus(classic, 'white', [], () => null)).toBe(
    'Your turn. Reach row 9.'
  );
  expect(frame.turnStatus(classic, 'black', [], () => null)).toBe(
    'South red circle to move.'
  );
  expect(frame.turnStatus(classic, 'black', [], () => 'avery')).toBe(
    'avery to move.'
  );
  const north = encodeQuoridor(
    present(
      playQuoridor(newQuoridor('classic'), 'e2'),
      "playQuoridor(newQuoridor('classic'), 'e2')"
    )
  );
  expect(frame.turnStatus(north, null, [], () => null)).toBe(
    'North gold diamond to move.'
  );
  expect(
    quoridorFrame(true).turnStatus(
      encodeQuoridor(newQuoridor('hill')),
      null,
      [],
      () => null
    )
  ).toBe('South red circle to move.');
});

test('the tools are the board’s actions, one pressed, and choosing one keeps the board', () => {
  const { clock, timers } = createHarnessClock();
  let session: GameFrameBoardSession<JSX.Element> | undefined;
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        {(() => {
          session = createQuoridorBoard({
            ...BOARD,
            position: encodeQuoridor(newQuoridor('classic')),
            interactive: true,
            testId: 'tools',
            onAction: () => undefined,
          });
          return session.Board();
        })()}
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(view.getByTestId('tools-coordinates'));
  const pressed = () =>
    ['move', 'h', 'v'].filter(
      (mode) =>
        view.getByTestId(`tools-mode-${mode}`).getAttribute('aria-pressed') ===
        'true'
    );
  expect(present(session, 'session').actions()).toEqual([]);
  expect(pressed()).toEqual(['move']);
  expect(view.queryByTestId('tools-action-a1v')).toBeNull();
  fireEvent.click(view.getByTestId('tools-mode-v'));
  expect(pressed()).toEqual(['v']);
  expect(view.getByTestId('tools-action-a1v')).toBeDefined();
  expect(view.container.textContent).not.toContain('walls');
  view.unmount();
});

// regression: quoridor-forced-pass-buried
const FORCED_PASS = (
  'e2 a4 e8 i6 e1 b4 e7 i5 e2 c4 f7 i6 a1h d4 f6 i5 ' +
  'c7h d3 f5 a3h f7h e3 f4 c5h a7v d2v e4 g3h g1h e2v d1h a5v'
).split(' ');

test('mandatory pass leads the tools and updates when the position changes', () => {
  // regression: quoridor-forced-pass-buried
  const [position, setPosition] = createSignal(
    encodeQuoridor(replayQuoridor('hill', FORCED_PASS))
  );
  const [interactive, setInteractive] = createSignal(true);
  const actions: string[] = [];
  const { clock, timers } = createHarnessClock();
  let session: GameFrameBoardSession<JSX.Element> | undefined;
  const view = render(() => {
    session = createQuoridorBoard({
      ...BOARD,
      get position() {
        return position();
      },
      get interactive() {
        return interactive();
      },
      testId: 'forced-pass',
      onAction: (action) => {
        actions.push(action);
      },
    });
    return (
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="content">{session.Board()}</TaskContext>
      </ClockProvider>
    );
  });
  const pass = view.getByTestId('forced-pass-action-pass');
  expect(pass.textContent).toContain('pass turn');
  expect(pass.hasAttribute('disabled')).toBe(false);
  expect(present(session, 'session').actions()).toEqual([]);
  expect(
    quoridorFrame(true).turnStatus(position(), 'white', [], (side) => side)
  ).toBe('No pawn move or wall is legal. Pass your turn.');
  fireEvent.click(pass);
  expect(actions).toEqual(['pass']);
  setInteractive(false);
  flush();
  expect(
    view.getByTestId('forced-pass-action-pass').hasAttribute('disabled')
  ).toBe(true);
  expect(view.getByTestId('forced-pass-wall-status').textContent).toContain(
    'read-only'
  );
  setPosition(encodeQuoridor(newQuoridor('hill')));
  setInteractive(true);
  flush();
  fireEvent.click(view.getByTestId('forced-pass-coordinates'));
  expect(view.queryByTestId('forced-pass-action-pass')).toBeNull();
  for (const mode of ['move', 'h', 'v'])
    expect(
      view.getByTestId(`forced-pass-mode-${mode}`).hasAttribute('disabled')
    ).toBe(false);
  view.unmount();
});

test('zero inventory disables both wall tools even when pawn moves remain', () => {
  // regression: quoridor-zero-wall-tools-enabled
  const game = replayQuoridor('hill', [
    ...FORCED_PASS.slice(0, 30),
    'd4',
    'i4',
  ]);
  const { clock, timers } = createHarnessClock();
  let session: GameFrameBoardSession<JSX.Element> | undefined;
  const view = render(() => {
    session = createQuoridorBoard({
      ...BOARD,
      position: encodeQuoridor(game),
      interactive: true,
      testId: 'zero-walls',
      onAction: () => undefined,
    });
    return (
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="content">{session.Board()}</TaskContext>
      </ClockProvider>
    );
  });
  fireEvent.click(view.getByTestId('zero-walls-coordinates'));
  expect(game.remaining[game.turn]).toBe(0);
  expect(
    view.getByTestId('zero-walls-mode-move').hasAttribute('disabled')
  ).toBe(false);
  for (const mode of ['h', 'v'])
    expect(
      view.getByTestId(`zero-walls-mode-${mode}`).hasAttribute('disabled')
    ).toBe(true);
  view.unmount();
});

// regression: health-4043-quoridor-routes-jump-at-every-turn
test('a seated player who waits keeps the turn choice in its place, and a watcher never gets one', () => {
  const opening = newQuoridor('hill');
  const [position, setPosition] = createSignal(encodeQuoridor(opening));
  const [interactive, setInteractive] = createSignal(true);
  const [viewer, setViewer] = createSignal<'white' | 'black' | null>('white');
  const { clock, timers } = createHarnessClock();
  const view = render(() => {
    const session = createQuoridorBoard({
      ...BOARD,
      get position() {
        return position();
      },
      get interactive() {
        return interactive();
      },
      get viewer() {
        return viewer();
      },
      testId: 'waiting',
      onAction: () => undefined,
    });
    return (
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="content">{session.Board()}</TaskContext>
      </ClockProvider>
    );
  });
  const choices = () =>
    [...view.container.querySelectorAll('[data-quoridor-turn] button')].map(
      (choice) => [
        choice.getAttribute('aria-label') ?? choice.textContent,
        choice.hasAttribute('disabled'),
      ]
    );
  const names = ['Move pawn', 'Place wall', 'Coordinates'];
  expect(choices()).toEqual(names.map((name) => [name, false]));

  setPosition(encodeQuoridor(replayQuoridor('hill', ['e2'])));
  setInteractive(false);
  flush();
  expect(choices()).toEqual(names.map((name) => [name, true]));

  const outOfWalls = replayQuoridor('hill', [
    ...FORCED_PASS.slice(0, 30),
    'd4',
    'i4',
  ]);
  expect(outOfWalls.remaining.slice(0, 2)).toEqual([0, 3]);
  setPosition(encodeQuoridor(outOfWalls));
  setViewer('black');
  flush();
  expect(choices()).toEqual(names.map((name) => [name, true]));

  setViewer(null);
  flush();
  expect(choices()).toEqual([]);
  view.unmount();
});

test('a finished Quoridor board keeps the turn footer slot mounted without buttons so the board does not resize on game end', () => {
  const won = replayQuoridor('classic', [
    'e2',
    'e8',
    'e3',
    'e7',
    'e4',
    'e6',
    'e5',
    'd6',
    'e6',
    'd5',
    'e7',
    'd4',
    'e8',
    'd3',
    'e9',
  ]);
  expect(won.winner).toBe(0);
  const [position, setPosition] = createSignal(
    encodeQuoridor(newQuoridor('classic'))
  );
  const [interactive, setInteractive] = createSignal(true);
  const { clock, timers } = createHarnessClock();
  const view = render(() => {
    const session = createQuoridorBoard({
      ...BOARD,
      get position() {
        return position();
      },
      get interactive() {
        return interactive();
      },
      testId: 'finish-keep',
      onAction: () => undefined,
    });
    return (
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="content">{session.Board()}</TaskContext>
      </ClockProvider>
    );
  });
  expect(view.container.querySelector('[data-quoridor-turn]')).not.toBeNull();
  expect(view.queryByTestId('finish-keep-turn-move')).not.toBeNull();
  setPosition(encodeQuoridor(won));
  setInteractive(false);
  flush();
  const turnSlot = view.container.querySelector('[data-quoridor-turn]');
  expect(turnSlot).not.toBeNull();
  expect(turnSlot?.querySelectorAll('button')).toHaveLength(0);
  expect(view.container.querySelector('[data-quoridor-access]')).not.toBeNull();
  expect(view.queryByTestId('finish-keep-coordinates')).toBeNull();
  view.unmount();
});
