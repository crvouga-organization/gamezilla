import { withBoardMoves } from '@product/app-shell-harness/game-session-move-list';
import type { Player } from '@product/walkthrough-harness/director';

type Reader = Pick<Player, 'ui' | 'see'>;
type Observer = Pick<Player, 'ui' | 'absent'>;

async function seeMove(p: Reader, id: string, notation?: string) {
  const trigger = p.ui.get('board-moves');
  if (!(await trigger.isVisible()))
    await trigger.wait('visible', { visibleOr: [id], timeoutMs: 15_000 });
  await withBoardMoves(p.ui, () => p.see(id, notation));
}

export function seeMatchMove(p: Reader, ply: number, notation?: string) {
  return seeMove(p, 'multiplayer-move-' + ply, notation);
}

export function seeSessionMove(p: Reader, ply: number, notation?: string) {
  return seeMove(p, 'game-session-review-move-' + ply, notation);
}

export function noMatchMove(p: Observer, ply: number) {
  return withBoardMoves(p.ui, () => p.absent('multiplayer-move-' + ply));
}

export function noSessionMove(p: Observer, ply: number) {
  return withBoardMoves(p.ui, () =>
    p.absent('game-session-review-move-' + ply)
  );
}

export async function seePausedOpening(
  p: Pick<Player, 'see' | 'attribute' | 'absent'>
) {
  await p.see('space-device-notice', 'Play paused until you reconnect.');
  await p.attribute('game-session-public', 'data-ply', '0');
  await p.attribute('game-session-public', 'data-canmove', 'false');
  await p.absent('game-session-review-move-1');
}

export function sessionMoveText(p: Pick<Player, 'ui' | 'loc'>, ply: number) {
  return withBoardMoves(p.ui, () =>
    p
      .loc('game-session-review-move-' + ply)
      .filter({ visible: true })
      .innerText()
  );
}

export async function selectMatchMove(
  p: Pick<Player, 'ui' | 'hit'>,
  ply: number
) {
  const row = 'multiplayer-move-' + ply;
  if (!(await p.ui.get(row).isVisible())) await p.hit('board-moves');
  await p.hit(row);
}
