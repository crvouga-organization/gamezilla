import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceFiles,
} from '@platform/fs-server/workspaces';
import {
  BoardRefusal,
  GameBoardStage,
} from '@product/game-ui-client/game-board-stage';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

const rail = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'game-session-layout.module.css'
  )
).text();

test('a board’s refusal is drawn in the stage’s feedback line and said aloud, and leaves with the refusal', () => {
  const [reason, setReason] = createSignal<string | null>(
    'That wall would block every path.'
  );
  const mounted = render(() => (
    <GameBoardStage>
      <div data-testid="board">
        <Show when={reason()}>
          {(said) => <BoardRefusal reason={said()} />}
        </Show>
      </div>
    </GameBoardStage>
  ));
  const feedback = mounted.container.querySelector(
    '[data-game-board-feedback]'
  );
  expect(feedback?.textContent).toBe('That wall would block every path.');
  expect(feedback?.hasAttribute('data-board-refusal')).toBe(true);
  expect(screen.getByRole('status').textContent).toBe(
    'That wall would block every path.'
  );
  expect(screen.getByTestId('board').textContent).toBe('');
  setReason(null);
  flush();
  expect(
    mounted.container.querySelector('[data-game-board-feedback]')
  ).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
});

test('a stage with no refusal adds no status line of its own', () => {
  render(() => (
    <GameBoardStage>
      <div data-testid="board" />
    </GameBoardStage>
  ));
  expect(screen.queryByRole('status')).toBeNull();
});

test('a refusal outside a stage is still a status line where the board wrote it', () => {
  render(() => <BoardRefusal reason="Not your turn." />);
  expect(screen.getByRole('status').textContent).toBe('Not your turn.');
});

test('a phone hides board guidance by sight only, and never while it holds a refusal', () => {
  expect(rail).toContain(
    '[data-board-guidance]:not(:focus-within, :has([data-board-refusal]))'
  );
});

test('a refusal keeps the identity its board gives it, wherever it is drawn', () => {
  const dataSet = { testid: 'board-refusal', code: 'blocked' };
  const mounted = render(() => (
    <GameBoardStage>
      <BoardRefusal reason="Blocked." dataSet={dataSet} />
    </GameBoardStage>
  ));
  const staged = screen.getByTestId('board-refusal');
  expect(staged.getAttribute('data-code')).toBe('blocked');
  expect(staged.hasAttribute('data-game-board-feedback')).toBe(true);
  mounted.unmount();
  render(() => <BoardRefusal reason="Blocked." dataSet={dataSet} />);
  expect(screen.getByTestId('board-refusal').getAttribute('role')).toBe(
    'status'
  );
});

test('the line leaves the half of the board the person pressed', () => {
  const [reason, setReason] = createSignal<string | null>(null);
  const mounted = render(() => (
    <GameBoardStage>
      <div data-game-surface="grid">
        <Show when={reason()}>
          {(said) => <BoardRefusal reason={said()} />}
        </Show>
      </div>
    </GameBoardStage>
  ));
  const surface = mounted.container.querySelector<HTMLElement>(
    '[data-game-surface]'
  );
  if (surface === null) throw new Error('Expected a playing surface');
  Object.defineProperty(surface, 'offsetHeight', { value: 400 });
  surface.getBoundingClientRect = () => new DOMRect(0, 100, 400, 400);
  const edgeAfterPress = (clientY: number, said: string) => {
    fireEvent.pointerDown(surface, { clientY });
    setReason(said);
    flush();
    return mounted.container
      .querySelector('[data-game-board-feedback]')
      ?.getAttribute('data-edge');
  };
  expect(edgeAfterPress(150, 'High.')).toBe('bottom');
  expect(edgeAfterPress(450, 'Low.')).toBe('top');
});

test('a refusal uses the clear margin even if it is next to the press', () => {
  const mounted = render(() => (
    <GameBoardStage>
      <div data-game-surface="grid">
        <BoardRefusal reason="Choose another column." />
      </div>
    </GameBoardStage>
  ));
  const board = mounted.container.querySelector<HTMLElement>(
    '[data-game-surface]'
  );
  const line = screen.getByRole('status');
  const room = line.parentElement;
  if (!board || !room) throw new Error('Missing board or refusal');
  Object.defineProperty(board, 'offsetHeight', { value: 400 });
  room.getBoundingClientRect = () => new DOMRect(0, 0, 400, 480);
  line.getBoundingClientRect = () => new DOMRect(0, 0, 240, 30);
  board.getBoundingClientRect = () => new DOMRect(0, 80, 400, 400);
  fireEvent.pointerDown(board, { clientY: 100 });
  flush();
  expect(line.dataset['edge']).toBe('top');
  expect(line.style.getPropertyValue('--feedback-inset')).toBe('50px');

  board.getBoundingClientRect = () => new DOMRect(0, 0, 400, 400);
  fireEvent.pointerDown(board, { clientY: 350 });
  flush();
  expect(line.dataset['edge']).toBe('bottom');
  expect(line.style.getPropertyValue('--feedback-inset')).toBe('50px');
});

const ROOT = findWorkspaceRoot(import.meta.dirname);
const SHARED_LINE = 'product/play/game-ui-client/src/game-board-stage/';

const OWN_REFUSALS: readonly (readonly [string, RegExp])[] = [
  ['marks its own element as the refusal line', /data-board-refusal=/],
  ['words the refusal as a story phrase', /purpose="refusedMove"/],
  [
    'draws a refusal outside BoardRefusal',
    /testId=\{?[`'"][^`'"]*-refusal[`'"]/,
  ],
  [
    'declares a refusal component of its own',
    /function \w*Refusal\([^)]*\): JSX/,
  ],
  ['paints a refusal of its own', /(^|\n)[^\n{]*\.refusal\b[^\n{]*\{/],
];

function boardSources(): readonly string[] {
  const boardPackages = new Set([
    '@product/game-ui-client',
    '@product/game-board-ui-client',
    '@product/chess-board-client',
    '@product/battleship-board-client',
    '@product/hearts-board-client',
    '@product/quoridor-board-client',
    '@product/sokoban-board-client',
  ]);
  const workspaces = readWorkspaces(ROOT).filter(
    (workspace) =>
      workspaceCategory(workspace) === 'client' &&
      (typeof workspace.manifest['game'] === 'string' ||
        boardPackages.has(workspace.name))
  );
  return workspaceFiles(workspaces, 'src/**/*.{tsx,css}').filter(
    (file) =>
      !file.startsWith(SHARED_LINE) && !/\.(stories|example)\./.test(file)
  );
}

test('no board draws a refusal of its own: every refused move goes through BoardRefusal', () => {
  const sources = boardSources();
  expect(sources.length).toBeGreaterThan(100);
  const own = sources.flatMap((file) => {
    const text = readFileSync(join(ROOT, file), 'utf8');
    return OWN_REFUSALS.filter(([, pattern]) => pattern.test(text)).map(
      ([what]) => `${file} ${what}`
    );
  });
  expect(own).toEqual([]);
});
