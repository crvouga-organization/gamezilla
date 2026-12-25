import type { DriverKey } from '@platform/ui-testing-shared/keys';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  moveChipText,
  readPuzzleHighlightedMove,
} from './puzzle-screen-observations';
import {
  POLL_MS,
  reachPuzzleCommand,
  stripProbe,
  WAIT_MS,
} from './puzzle-screen-shared';
import { openPuzzleStatsPlace, readListedRows } from './puzzle-stats-records';

export type PuzzleReviewProbe = {
  readonly move: number;
  readonly of: number;
  readonly animated: boolean;
};

export async function readPuzzleReview(
  s: ProductHarness,
  actorId: string
): Promise<PuzzleReviewProbe | null> {
  try {
    const ui = await actorUi(s, actorId);
    const parts = stripProbe(
      await ui.get(Handles.chessPuzzleReviewTest).text()
    ).split('|');
    if (parts.length < 4) return null;
    const move = Number.parseInt(parts[0] ?? '', 10);
    const of = Number.parseInt(parts[1] ?? '', 10);
    if (!Number.isFinite(move) || !Number.isFinite(of)) return null;
    return { move, of, animated: parts[2] === '1' };
  } catch {
    return null;
  }
}

export async function readPuzzleReviewPosition(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  try {
    const ui = await actorUi(s, actorId);
    const position = stripProbe(
      await ui.get(Handles.chessPuzzleReviewTestFen).text()
    );
    return position.length > 0 ? position : null;
  } catch {
    return null;
  }
}

export async function readPuzzleReviewMoves(
  s: ProductHarness,
  actorId: string
): Promise<readonly string[]> {
  const ui = await actorUi(s, actorId);
  const texts = await readListedRows(ui, Handles.chessPuzzleMovePly);
  return texts.map((text) => moveChipText(text));
}

export async function readPuzzleReviewHighlight(
  s: ProductHarness,
  actorId: string
): Promise<number | null> {
  const move = await readPuzzleHighlightedMove(s, actorId);
  return move === null ? null : move.index + 1;
}

export const openPuzzleReviewFromLog = scenarioAction({
  name: 'openPuzzleReviewFromLog',
  act: async (s, actorId: string, puzzleId: string) => {
    const ui = await actorUi(s, actorId);
    await Promise.resolve(openPuzzleStatsPlace.act(s, actorId, 'log'));
    await ui.get(Handles.chessGameLogRow(puzzleId)).tap({ timeoutMs: WAIT_MS });
    const frame = ui.get(Handles.chessPuzzleBoardFrame);
    const board = ui.get(Handles.chessPuzzleReviewBoard);
    await pollUntil(
      s,
      async () => {
        if (await frame.isVisible()) await frame.layout();
        if (!(await board.isVisible())) return null;
        const review = await readPuzzleReview(s, actorId);
        return review !== null && review.of > 0 ? true : null;
      },
      { maxMs: WAIT_MS, stepMs: POLL_MS, description: 'the review' }
    );
  },
});

export type ReviewControl = 'start' | 'back' | 'forward' | 'end';

export const useReviewControl = scenarioAction({
  name: 'useReviewControl',
  act: async (s, actorId: string, control: ReviewControl) => {
    const ui = await actorUi(s, actorId);
    const target = await reachPuzzleCommand(
      ui,
      Handles.chessPuzzleMoveNav(control)
    );
    await target.tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  },
});

export const chooseReviewMove = scenarioAction({
  name: 'chooseReviewMove',
  act: async (s, actorId: string, move: number) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.chessPuzzleMovePly(move - 1)).tap({
      timeoutMs: WAIT_MS,
    });
    await s.session.waitForIdle();
  },
});

export const pressReviewKey = scenarioAction({
  name: 'pressReviewKey',
  act: async (s, actorId: string, key: DriverKey) => {
    const ui = await actorUi(s, actorId);
    await ui.key(key);
    await s.session.waitForIdle();
  },
});

export const flickReview = scenarioAction({
  name: 'flickReview',
  act: async (s, actorId: string, direction: 'back' | 'forward') => {
    const ui = await actorUi(s, actorId);
    const board = ui.get(Handles.chessPuzzleReviewBoard);
    await board.layout();
    const from = direction === 'forward' ? 0.85 : 0.15;
    const to = direction === 'forward' ? 0.15 : 0.85;
    await board.drag(
      { xRatio: from, yRatio: 0.5 },
      { xRatio: to, yRatio: 0.5 }
    );
    await s.session.waitForIdle();
  },
});
