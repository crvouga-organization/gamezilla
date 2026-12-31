import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupI18n } from '@lingui/core';
import {
  ClockProvider,
  type ClockProviderProps,
  type FramePort,
} from '@platform/clock-client/solid';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, render, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { flush, Show } from 'solid-js';
import { GuidedPlay, Playfield } from '../src/game-activity';
import {
  GameBoardTemplate,
  useCompanionTurn,
} from '../src/game-session-layout/index';

afterEach(cleanup);

const css = (path: string): string =>
  readFileSync(join(import.meta.dir, '../src', path), 'utf8');

function paintedStage(content: () => JSX.Element) {
  const timeouts = new Map<unknown, () => void>();
  const frames = new Map<number, (at: number) => void>();
  let next = 0;
  const timers: ClockProviderProps['timers'] = {
    setTimeout: (run) => {
      next += 1;
      timeouts.set(next, run);
      return next;
    },
    clearTimeout: (handle) => {
      timeouts.delete(handle);
    },
    setInterval: () => 0,
    clearInterval: () => undefined,
  };
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (run) => {
      next += 1;
      frames.set(next, run);
      return next;
    },
    cancel: (handle) => {
      frames.delete(handle);
    },
  };
  render(() => (
    <I18nProvider i18n={setupI18n({ locale: 'en', messages: { en: {} } })}>
      <ClockProvider clock={{ now: () => 0 }} timers={timers} frame={frame}>
        <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
          {content()}
        </ThemeProvider>
      </ClockProvider>
    </I18nProvider>
  ));
  return {
    paint: (): void => {
      const queued = [...frames.values()];
      frames.clear();
      for (const run of queued) run(0);
      const due = [...timeouts.values()];
      timeouts.clear();
      for (const run of due) run();
      flush();
    },
  };
}

const drawn = (): readonly string[] =>
  ['players', 'board', 'resign', 'portrait'].filter(
    (id) => screen.queryByTestId(id) !== null
  );

function Companion(): JSX.Element {
  const turn = useCompanionTurn();
  return (
    <div data-testid="companion-room">
      <Show when={turn()}>
        <span data-testid="portrait" />
      </Show>
    </div>
  );
}

const slot = (name: string): Element | null =>
  document.querySelector(`[data-game-slot="${name}"]`);

// regression: game-start-mounts-the-companion-with-the-board
test('starting a game draws its controls first and its companion in a paint after the board', () => {
  const stage = paintedStage(() => (
    <GameBoardTemplate
      activity="play"
      deferBoard
      companion={<Companion />}
      actions={<button type="button" data-testid="resign" />}
    >
      <Playfield
        source="session"
        participants={2}
        players={<span data-testid="players" />}
        state={undefined}
        operations={undefined}
      >
        <div data-testid="board" />
      </Playfield>
    </GameBoardTemplate>
  ));
  expect(drawn()).toEqual(['resign']);
  const room = screen.getByTestId('companion-room');
  expect(slot('companion')?.contains(room)).toBe(true);
  stage.paint();
  expect(drawn()).toEqual(['players', 'resign']);
  stage.paint();
  expect(drawn()).toEqual(['players', 'board', 'resign']);
  const board = screen.getByTestId('board');
  stage.paint();
  expect(drawn()).toEqual(['players', 'board', 'resign', 'portrait']);
  expect(screen.getByTestId('companion-room')).toBe(room);
  expect(screen.getByTestId('board')).toBe(board);
});

const coming = (kind: string): Element | null =>
  document.querySelector(`[data-game-board-stage][data-playfield="${kind}"]`);

function cardTable(setup?: JSX.Element): JSX.Element {
  return (
    <GameBoardTemplate activity="match" actions={undefined}>
      <Playfield
        source="match"
        participants={4}
        players={undefined}
        field="card-table"
        preparation={setup}
      >
        <div data-testid="board" />
      </Playfield>
    </GameBoardTemplate>
  );
}

test('the frame knows which board is coming before the board is drawn, but not while a game is set up', () => {
  const stage = paintedStage(() => cardTable());
  stage.paint();
  expect(drawn()).toEqual([]);
  expect(coming('card-table')).not.toBeNull();
  stage.paint();
  expect(drawn()).toEqual(['board']);
  expect(coming('card-table')).not.toBeNull();
  cleanup();
  paintedStage(() => cardTable(<div data-testid="portrait" />)).paint();
  expect(drawn()).toEqual(['portrait']);
  expect(coming('card-table')).toBeNull();
});

// regression: companion-shrinks-when-the-puzzle-board-arrives
test('a puzzle shows its companion together with the board and the history that share its room', () => {
  const stage = paintedStage(() => (
    <GameBoardTemplate
      activity="puzzle"
      companion={<Companion />}
      history={<span data-testid="history" />}
      actions={<button type="button" data-testid="resign" />}
    >
      <Playfield source="puzzle" rules={null}>
        <div data-testid="board" />
      </Playfield>
    </GameBoardTemplate>
  ));
  expect(drawn()).toEqual(['resign']);
  expect(slot('companion')).toBeNull();
  stage.paint();
  expect(drawn()).toEqual(['board', 'resign', 'portrait']);
  expect(screen.getByTestId('history')).toBeInTheDocument();
});

// regression: chess-study-mounts-in-one-frame
test('a study paints its controls before it mounts the board, a lesson mounts both', () => {
  const guided = (task: 'study' | 'lesson') => () => (
    <GuidedPlay
      task={task}
      objective="White to move"
      explanation="A fork"
      commands={<button type="button" data-testid="resign" />}
    >
      <div data-testid="board" />
    </GuidedPlay>
  );
  const study = paintedStage(guided('study'));
  expect(drawn()).toEqual(['resign']);
  study.paint();
  expect(drawn()).toEqual(['board', 'resign']);
  cleanup();
  paintedStage(guided('lesson'));
  expect(drawn()).toEqual(['board', 'resign']);
});

// regression: board-fit-restyles-every-square
test('a board fit reaches the stage, its region, content and players, and stops at what is inside them', () => {
  const stage = css('game-board-stage/game-board-stage.module.css');
  expect(stage).not.toContain('@property --game-board-room');
  expect(stage).toMatch(
    /\[data-game-board-stage\] > :not\(\.region, \.players\),\s*\.region > :not\(\.content\),\s*:is\(\.content, \.players\) > \* \{\s*--game-board-room: initial;\s*\}/
  );
});
