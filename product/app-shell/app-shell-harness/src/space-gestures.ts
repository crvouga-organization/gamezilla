import { validation } from '@platform/assert-shared/singleton';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { tapSpaceBarControl } from '@product/spaces-harness/space-bar-gestures';
import { Handles } from '@product/test-ids-shared/handles';
import { spaceBarShown } from '@product/test-world-harness/driver-gestures';
import { attemptSucceeds } from './journey-attempt';
import { expectVisible, JOURNEY_WAIT_MS, tap } from './journey-gestures';

const BOARD_MEASURE_LIMIT = 20;
const BOARD_SETTLE_MS = 1_000;

export async function takeSpaceControlIfNeeded(ui: Driver): Promise<void> {
  const takeover = ui.get('space-use-this-device');
  if (await takeover.isVisible()) {
    await takeover.wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
    await tapSpaceBarControl(ui, 'space-use-this-device', JOURNEY_WAIT_MS);
    await takeover.wait('hidden', { timeoutMs: JOURNEY_WAIT_MS });
  }
}

export async function expectGamesOffered(ui: Driver): Promise<void> {
  await expectVisible(ui, Handles.gameMenu('chess'));
}

export async function startChessPuzzle(ui: Driver): Promise<void> {
  await tap(ui, Handles.gameMenu('chess'));
  await tap(ui, Handles.gameChoice('puzzle'));
  await ui
    .get(Handles.puzzleFeedStart)
    .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
  await tap(ui, Handles.puzzleFeedStart);
  await expectVisible(ui, Handles.puzzleFeedPlayScreen);
}

async function expectBoardLaidOut(ui: Driver): Promise<void> {
  const frame = ui.get(Handles.puzzleFeedBoardFrame);
  const board = ui.get(Handles.puzzleFeedBoard);
  for (let attempt = 0; attempt < BOARD_MEASURE_LIMIT; attempt += 1) {
    if (await frame.isVisible()) await frame.layout();
    if (
      await attemptSucceeds(() =>
        board.expect.visible({ timeoutMs: BOARD_SETTLE_MS })
      )
    )
      break;
  }
  await expectVisible(ui, Handles.puzzleFeedBoard);
  const box = await board.layout();
  validation.ok(
    box !== null && box.width > 0 && box.height > 0,
    `the puzzle board has no size: ${JSON.stringify(box)}`
  );
}

export async function expectPuzzlePlayable(ui: Driver): Promise<void> {
  await expectBoardLaidOut(ui);
  await expectVisible(ui, Handles.puzzleFeedActionHint);
  const poolEmpty = await ui.get(Handles.puzzleFeedEmptyPool).isVisible();
  validation.ok(!poolEmpty, 'the puzzle pool is empty: no puzzle to play');
}

export async function expectSpaceEnded(ui: Driver): Promise<void> {
  await expectVisible(ui, Handles.spaceStopped);
}

export async function expectInSpace(ui: Driver): Promise<void> {
  await expectVisible(ui, Handles.spaceClose);
}

const LINK_POLLS = 10;
const LINK_SETTLE_MS = 2_000;

type LinkOffer = 'join' | 'ended' | 'inside';

async function linkOffer(ui: Driver): Promise<LinkOffer | null> {
  if (await ui.get(Handles.spaceStopped).isVisible()) return 'ended';
  if (await spaceBarShown(ui)) return 'inside';
  if (await ui.get(Handles.spaceJoin).isVisible()) return 'join';
  return null;
}

export async function joinFromLink(ui: Driver): Promise<void> {
  for (let attempt = 0; attempt < LINK_POLLS; attempt += 1) {
    const offer = await linkOffer(ui);
    if (offer === 'ended' || offer === 'inside') return;
    if (offer === 'join') {
      await tap(ui, Handles.spaceJoin);
      return;
    }
    await attemptSucceeds(() =>
      ui.get(Handles.spaceJoin).expect.visible({ timeoutMs: LINK_SETTLE_MS })
    );
  }
  throw new Error('the space link did not offer to join or say it ended');
}
