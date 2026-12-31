import type { PuzzleInteractionKind } from './interaction-entities';
import { PUZZLE_INTERACTION_KIND } from './interaction-entities';
import type { PuzzlePlayStatus } from './play-attr';
import { PUZZLE_PLAY_STATUS } from './play-attr';

type AppendInteraction = (
  kind: PuzzleInteractionKind,
  extra?: {
    uci?: string | null;
    correct?: boolean | null;
    solveIdx?: number;
  }
) => void;

type RoomStatus = PuzzlePlayStatus | 'loading';

type SyncCtx = {
  prev: RoomStatus | null;
  status: RoomStatus;
  myId: string;
  solveIdx: number;
  prevSolveIdx: number | null;
  lastUci: string | null;
  appendInteraction: AppendInteraction;
};

function appendWrongMove(ctx: SyncCtx): void {
  const { prev, status, solveIdx, prevSolveIdx, lastUci } = ctx;
  if (prev !== PUZZLE_PLAY_STATUS.solving || lastUci === null) return;
  if (status !== PUZZLE_PLAY_STATUS.wrong) return;
  ctx.appendInteraction(PUZZLE_INTERACTION_KIND.moved, {
    uci: lastUci,
    correct: false,
    solveIdx: prevSolveIdx ?? solveIdx,
  });
}

export function syncInteractionForRoomStatus(args: SyncCtx): void {
  if (args.myId.length === 0 || args.status === 'loading') return;
  appendWrongMove(args);
}
