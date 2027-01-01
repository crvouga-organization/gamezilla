import type { Driver } from '@platform/ui-testing-shared/driver';
import { JOURNEY_WAIT_MS, tap } from './journey-gestures';

async function listedMoveVisible(ui: Driver, ply: number): Promise<boolean> {
  return ui.get(`game-session-review-move-${String(ply)}`).isVisible();
}

/** Live play keeps the move list behind the board history control. */
async function withGameSessionMoveRecord<T>(
  ui: Driver,
  read: () => Promise<T>
): Promise<T> {
  const already = await listedMoveVisible(ui, 1);
  const trigger = ui.get('board-moves');
  const opened = !already && (await trigger.isVisible());
  if (opened) await tap(ui, 'board-moves');
  try {
    return await read();
  } finally {
    if (opened) await ui.key('escape');
  }
}

export async function expectGameSessionMoveVisible(
  ui: Driver,
  ply: number
): Promise<void> {
  await withGameSessionMoveRecord(ui, () =>
    ui
      .get(`game-session-review-move-${String(ply)}`)
      .expect.visible({ timeoutMs: JOURNEY_WAIT_MS })
  );
}

export async function expectGameSessionMoveText(
  ui: Driver,
  ply: number,
  text: string,
  timeoutMs = JOURNEY_WAIT_MS
): Promise<void> {
  await withGameSessionMoveRecord(ui, () =>
    ui
      .get(`game-session-review-move-${String(ply)}`)
      .expect.text(text, { exact: true, timeoutMs })
  );
}

export async function readGameSessionMoveText(
  ui: Driver,
  ply: number
): Promise<string | null> {
  return withGameSessionMoveRecord(ui, () =>
    ui.get(`game-session-review-move-${String(ply)}`).text()
  );
}

export async function expectGameSessionMoveHidden(
  ui: Driver,
  ply: number
): Promise<void> {
  await withGameSessionMoveRecord(ui, () =>
    ui
      .get(`game-session-review-move-${String(ply)}`)
      .expect.hidden({ timeoutMs: JOURNEY_WAIT_MS })
  );
}

export async function tapGameSessionListedMove(
  ui: Driver,
  ply: number
): Promise<void> {
  const move = ui.get(`game-session-review-move-${String(ply)}`);
  if (!(await move.isVisible()) && (await ui.get('board-moves').isVisible()))
    await tap(ui, 'board-moves');
  await tap(ui, `game-session-review-move-${String(ply)}`);
}
