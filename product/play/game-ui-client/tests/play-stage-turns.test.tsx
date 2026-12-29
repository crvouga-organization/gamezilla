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
import { createSignal, flush, Loading, lazy, onSettled, Show } from 'solid-js';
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
  let nowMs = 0;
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
    monotonicNow: () => {
      nowMs += 9;
      return nowMs;
    },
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

function drawnNext(stage: { readonly paint: () => void }): readonly string[] {
  const before = drawn().length;
  for (let turn = 0; turn < 4 && drawn().length === before; turn += 1)
    stage.paint();
  return drawn();
}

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
  expect(drawn()).toEqual([]);
  expect(drawnNext(stage)).toEqual(['resign']);
  const room = screen.getByTestId('companion-room');
  expect(slot('companion')?.contains(room)).toBe(true);
  expect(drawnNext(stage)).toEqual(['players', 'resign']);
  expect(drawnNext(stage)).toEqual(['players', 'board', 'resign']);
  const board = screen.getByTestId('board');
  expect(drawnNext(stage)).toEqual(['players', 'board', 'resign', 'portrait']);
  expect(screen.getByTestId('companion-room')).toBe(room);
  expect(screen.getByTestId('board')).toBe(board);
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
  expect(drawn()).toEqual([]);
  expect(drawnNext(study)).toEqual(['resign']);
  expect(drawnNext(study)).toEqual(['board', 'resign']);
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

// regression: board-started-before-it-was-shown
test('a board whose file comes late starts on the page and holds nothing up until then', async () => {
  const startedOnPage: boolean[] = [];
  function Board(): JSX.Element {
    let board: HTMLDivElement | undefined;
    onSettled(() => {
      startedOnPage.push(board?.isConnected === true);
    });
    return <div ref={board} data-testid="board" />;
  }
  let arrive = (): void => undefined;
  const LateBoard = lazy(
    () =>
      new Promise<{ readonly default: typeof Board }>((resolve) => {
        arrive = () => resolve({ default: Board });
      })
  );
  const [move, setMove] = createSignal(0);
  const [turn, setTurn] = createSignal('Your turn');
  const stage = paintedStage(() => (
    <Loading>
      <GameBoardTemplate
        activity="match"
        status={
          <span data-testid="status">{`Move ${move()} · ${turn()}`}</span>
        }
        actions={<button type="button" data-testid="resign" />}
      >
        <Playfield
          source="match"
          participants={2}
          players={<span data-testid="players" />}
        >
          <LateBoard />
        </Playfield>
      </GameBoardTemplate>
    </Loading>
  ));
  for (const played of [1, 2, 3]) {
    setMove(played);
    stage.paint();
  }
  expect(drawn()).toEqual(['players', 'resign']);
  expect(screen.getByTestId('status').textContent).toBe('Move 3 · Your turn');
  setTurn('Avery to play');
  flush();
  expect(screen.getByTestId('status').textContent).toBe(
    'Move 3 · Avery to play'
  );
  arrive();
  await screen.findByTestId('board');
  expect(startedOnPage).toEqual([true]);
});
