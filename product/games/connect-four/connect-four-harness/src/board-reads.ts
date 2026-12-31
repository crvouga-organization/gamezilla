import { decodeConnectFour } from '@product/connect-four-shared/connect-four';
import { GAME_SESSION_BOARD } from '@product/game-session-harness/game-session-moves';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

const CELLS = 42;

export async function countWinningCells(
  readWinning: (cell: number) => Promise<string | null>
): Promise<number> {
  let winningShown = 0;
  for (let cell = 0; cell < CELLS; cell++) {
    if ((await readWinning(cell)) === 'true') winningShown += 1;
  }
  return winningShown;
}

function parseBoardCells(cells: string | null): number[] {
  if (cells === null) return [];
  const parsed: unknown = JSON.parse(cells);
  if (!Array.isArray(parsed) || !parsed.every(isCellValue))
    throw new Error('Connect Four board cells are malformed');
  return parsed;
}

function isCellValue(value: unknown): value is number {
  return typeof value === 'number';
}

export async function connectFourView(s: ProductHarness, actor = 'alice') {
  const screen = await readGameSessionScreen(s, actor);
  if (screen?.current === undefined || screen.current === null)
    throw new Error('No Connect Four board');
  const ui = await actorUi(s, actor);
  const cells = await ui.get(GAME_SESSION_BOARD).attribute('data-cells');
  const winningShown = await countWinningCells((cell) =>
    ui.get(`${GAME_SESSION_BOARD}-cell-${cell}`).attribute('data-winning')
  );
  return {
    ...screen,
    winningShown,
    board: parseBoardCells(cells),
    game: decodeConnectFour(screen.position),
    preview: Number(
      await ui.get(GAME_SESSION_BOARD).attribute('data-preview-cell')
    ),
  };
}

export async function connectFourStatus(s: ProductHarness, actor: string) {
  return (await actorUi(s, actor)).get('game-session-status').text();
}

export async function connectFourBoardDescription(
  s: ProductHarness,
  actor: string
) {
  return (await actorUi(s, actor)).get(GAME_SESSION_BOARD).text();
}
