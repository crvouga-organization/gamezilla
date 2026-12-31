import { attemptOnDevice } from '@product/game-puzzle-harness/content-game-reads';
import { decodeSokobanBoard } from '@product/sokoban-shared/sokoban-definition';
import {
  decodeSokobanAction,
  decodeSokobanPosition,
} from '@product/sokoban-shared/sokoban-position';
import { solveSokoban } from '@product/sokoban-shared/sokoban-solver';
import type {
  SokobanDirection,
  SokobanPosition,
} from '@product/sokoban-shared/sokoban-types';
import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import {
  clickWhenReady,
  devicePlay,
  playView,
  screensOf,
  settlePlay,
  waitFor,
} from './sokoban-screen';
import type { SokobanHarness } from './sokoban-system';

const KEYS: Readonly<Record<SokobanDirection, string>> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
};

function playing(s: SokobanHarness, clientId: string): string {
  const play = screensOf(s, clientId).play;
  if (play === null) throw new Error(`${clientId} is not playing`);
  return play.attemptId;
}

export async function playedPosition(
  s: SokobanHarness,
  clientId: string
): Promise<{
  readonly definition: string;
  readonly positionId: string;
  readonly position: SokobanPosition;
} | null> {
  const saved = await attemptOnDevice(s, clientId, playing(s, clientId));
  const board = decodeSokobanBoard(saved?.definition ?? '');
  if (saved === null || !board.valid) return null;
  const position = decodeSokobanPosition(board.value, saved.state);
  return position.valid
    ? {
        definition: saved.definition,
        positionId: saved.positionId,
        position: position.value,
      }
    : null;
}

async function afterChange(
  s: SokobanHarness,
  clientId: string,
  before: string | undefined
): Promise<void> {
  await waitFor(
    s,
    async () => (await playedPosition(s, clientId))?.positionId !== before
  );
  await settlePlay(s, clientId);
}

export async function moveOnScreen(
  s: SokobanHarness,
  clientId: string,
  direction: SokobanDirection
): Promise<void> {
  const view = playView(s, clientId);
  const before = (await playedPosition(s, clientId))?.positionId;
  fireEvent.keyDown(view.getByTestId('sokoban-board'), {
    key: KEYS[direction],
  });
  flush();
  const refusal = screen.queryByTestId('sokoban-refusal');
  screensOf(s, clientId).told = refusal?.getAttribute('data-code') ?? null;
  if (refusal === null) await afterChange(s, clientId, before);
}

export function dismissSolvedOverlay(view: ReturnType<typeof playView>): void {
  const close = view.queryByTestId('game-result-close');
  if (close === null) return;
  fireEvent.click(close);
  flush();
}

export async function travelOnScreen(
  s: SokobanHarness,
  clientId: string,
  kind: 'undo' | 'redo'
): Promise<void> {
  const view = playView(s, clientId);
  dismissSolvedOverlay(view);
  const button = view.getByTestId(`content-${kind}`);
  if (button.hasAttribute('disabled')) {
    screensOf(s, clientId).told =
      kind === 'undo' ? 'PUZZLE_NO_EARLIER_POSITION' : 'PUZZLE_NO_REDO';
    return;
  }
  screensOf(s, clientId).told = null;
  const before = (await playedPosition(s, clientId))?.positionId;
  fireEvent.click(button);
  await afterChange(s, clientId, before);
}

export async function restartOnScreen(
  s: SokobanHarness,
  clientId: string
): Promise<void> {
  const view = playView(s, clientId);
  dismissSolvedOverlay(view);
  const earlier = playing(s, clientId);
  await clickWhenReady(s, view, 'content-restart');
  await clickWhenReady(s, view, 'content-restart-confirm');
  await waitFor(
    s,
    () =>
      view.queryByTestId('content-restart-confirm') === null &&
      view.queryByTestId('content-attempt')?.getAttribute('data-attemptid') !==
        earlier
  );
  const play = await devicePlay(s, clientId);
  const source = play.attempts.find((entry) => entry.id === earlier)?.source_id;
  const restarted = play.attempts
    .filter((entry) => entry.source_id === source && entry.id !== earlier)
    .toSorted((a, b) => b.activity_order - a.activity_order)[0];
  if (restarted === undefined) throw new Error('No restarted attempt');
  const screens = screensOf(s, clientId);
  if (screens.play !== null) screens.play.attemptId = restarted.id;
  await waitFor(s, async () => (await playedPosition(s, clientId)) !== null);
  await settlePlay(s, clientId);
}

export async function completeOnScreen(
  s: SokobanHarness,
  clientId: string
): Promise<void> {
  const played = await playedPosition(s, clientId);
  const board = decodeSokobanBoard(played?.definition ?? '');
  if (played === null || !board.valid) throw new Error('Nothing to complete');
  const solution = solveSokoban(
    {
      ...board.value,
      worker: played.position.worker,
      crates: played.position.crates,
    },
    { maxStates: 200_000 }
  );
  if (solution.status !== 'solved') throw new Error('No completion is left');
  for (const action of solution.actions) {
    const direction = decodeSokobanAction(action);
    if (!direction.valid) throw new Error(`Unreadable action ${action}`);
    await moveOnScreen(s, clientId, direction.value);
  }
}
