import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  Driver,
  DriverNode,
} from '@pkgs/ui-testing-root-shared-ts/driver';

export const WAIT_MS = 15_000;
export const POLL_MS = 250;
export const INTERACTIVE_MS = 2_500;

export const PUZZLE_BOARD = Handles.chessPuzzleBoard;

export function stripProbe(text: string | null | undefined): string {
  return (text ?? '').replace(/​/g, '').trim();
}

const MORE_COMMANDS = ['game-session-commands', 'game-command-more'];

export async function reachPuzzleCommand(
  ui: Driver,
  handle: string
): Promise<DriverNode> {
  const target = ui.get(handle);
  for (const id of MORE_COMMANDS) {
    if (await target.isVisible()) break;
    const more = ui.get(id);
    if (await more.isVisible()) await more.tap({ timeoutMs: WAIT_MS });
  }
  return target;
}
