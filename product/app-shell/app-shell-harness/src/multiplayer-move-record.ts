import type { Driver } from '@platform/ui-testing-shared/driver';
import { JOURNEY_WAIT_MS, tap } from './journey-gestures';

async function moveShown(ui: Driver, ply: number): Promise<boolean> {
  return ui.get(`multiplayer-move-${String(ply)}`).isVisible();
}

async function openMoves(ui: Driver): Promise<boolean> {
  if (await ui.get('board-moves').isVisible()) {
    await tap(ui, 'board-moves');
    return true;
  }
  if (await ui.get('multiplayer-all-moves').isVisible()) {
    await tap(ui, 'multiplayer-all-moves');
    return true;
  }
  if (await ui.get('multiplayer-open-moves').isVisible()) {
    await tap(ui, 'multiplayer-open-moves');
    return true;
  }
  return false;
}

async function closeMoves(ui: Driver): Promise<void> {
  if (await ui.get('multiplayer-moves-close').isVisible())
    await tap(ui, 'multiplayer-moves-close');
  else await ui.key('escape');
}

/** Live matched play keeps the move list behind the board history control. */
async function withMultiplayerMoveRecord<T>(
  ui: Driver,
  ply: number,
  read: () => Promise<T>
): Promise<T> {
  const already = await moveShown(ui, ply);
  const opened = !already && (await openMoves(ui));
  try {
    return await read();
  } finally {
    if (opened) await closeMoves(ui);
  }
}

export async function expectMultiplayerMoveVisible(
  ui: Driver,
  ply: number
): Promise<void> {
  await withMultiplayerMoveRecord(ui, ply, () =>
    ui
      .get(`multiplayer-move-${String(ply)}`)
      .expect.visible({ timeoutMs: JOURNEY_WAIT_MS })
  );
}

export async function expectMultiplayerMoveText(
  ui: Driver,
  ply: number,
  text: string,
  timeoutMs = JOURNEY_WAIT_MS
): Promise<void> {
  await withMultiplayerMoveRecord(ui, ply, () =>
    ui
      .get(`multiplayer-move-${String(ply)}`)
      .expect.text(text, { exact: false, timeoutMs })
  );
}
