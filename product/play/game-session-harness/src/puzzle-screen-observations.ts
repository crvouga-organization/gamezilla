import { isRecordingHaptics } from '@platform/device-shared/haptics';
import { ElementNotFoundError } from '@platform/ui-testing-shared/element-not-found-error';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  bringToFront,
  visible,
} from '@product/test-world-harness/observations';
import { isPuzzleSetupShown } from './puzzle-places';
import { readPuzzleBoardPosition } from './puzzle-probe';
import { stripProbe } from './puzzle-screen-shared';

export async function readPuzzleBoardPair(
  s: ProductHarness,
  first: string,
  second: string
): Promise<{ readonly first: string | null; readonly second: string | null }> {
  await bringToFront(s, first);
  const firstPosition = await readPuzzleBoardPosition(s, first);
  await bringToFront(s, second);
  const secondPosition = await readPuzzleBoardPosition(s, second);
  return { first: firstPosition, second: secondPosition };
}

export async function isPuzzleExitOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  return ui.get(Handles.navBack).isVisible();
}

export async function isPuzzleScreenShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  return ui.get(Handles.puzzleFeedPlayScreen).isVisible();
}

export async function isPuzzleOfflineNoticeShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const frame = ui.get(Handles.puzzleFeedBoardFrame);
  if (await frame.isVisible()) await frame.layout();
  return ui.get(Handles.puzzleFeedOffline).isVisible();
}

export async function isEmptyFeedShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const frame = ui.get(Handles.puzzleFeedBoardFrame);
  if (await frame.isVisible()) await frame.layout();
  return ui.get(Handles.puzzleFeedEmptyPool).isVisible();
}

export async function isEmptyFeedForNoFailedAttempts(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  if (!(await isEmptyFeedShown(s, actorId))) return false;
  const ui = await actorUi(s, actorId);
  return ui.get(Handles.puzzleFeedEmptyPoolNoFailed).isVisible();
}

export async function isPuzzleLimitShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const frame = ui.get(Handles.puzzleFeedBoardFrame);
  if (await frame.isVisible()) await frame.layout();
  return ui.get(Handles.puzzleFeedLimit).isVisible();
}

export async function isPuzzleLimitUsageOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  if (!(await isPuzzleLimitShown(s, actorId))) return false;
  const ui = await actorUi(s, actorId);
  const action = ui.get(`${Handles.puzzleFeedLimit}-action`);
  if (!(await action.isVisible())) return false;
  return (await action.text())?.trim() === 'View usage';
}

export async function readPuzzleControls(s: ProductHarness, actorId: string) {
  return {
    retryOffered: await visible(s, actorId, [Handles.puzzleFeedActionRetry]),
    moveOnOffered:
      (await visible(s, actorId, [Handles.puzzleFeedActionNext])) ||
      (await visible(s, actorId, [Handles.puzzleFeedSummaryNext])),
    resultMoveOnOffered: await visible(s, actorId, [
      Handles.puzzleFeedSummaryNext,
    ]),
    resultShown: await visible(s, actorId, [Handles.puzzleFeedSummary]),
    feedSettingsOpen: await isPuzzleSetupShown(s, actorId),
  };
}

export async function readPuzzlePrompt(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  try {
    const ui = await actorUi(s, actorId);
    return stripProbe(await ui.get(Handles.puzzleFeedStatusLabel).text());
  } catch {
    return null;
  }
}

const MOVE_NUMBER = /^\d+(?:\.{1,3}|…)[\s\u00a0]+/;

export function moveChipText(text: string | null | undefined): string {
  return stripProbe(text).replace(MOVE_NUMBER, '');
}

export async function readPuzzleHighlightedMove(
  s: ProductHarness,
  actorId: string
): Promise<{ readonly index: number; readonly text: string } | null> {
  const ui = await actorUi(s, actorId);
  const probe = ui.get(Handles.puzzleFeedMovePlySelected);
  try {
    const index = Number.parseInt(stripProbe(await probe.text()), 10);
    if (!Number.isFinite(index)) return null;
    const chip = ui.get(Handles.puzzleFeedMovePly(index));
    if (!(await chip.isVisible())) return null;
    return { index, text: moveChipText(await chip.text()) };
  } catch (error) {
    if (error instanceof ElementNotFoundError) return null;
    throw error;
  }
}

export type ShownRatingChange = 'raised' | 'lowered' | 'unchanged' | 'unrated';

export async function readShownRatingChange(
  s: ProductHarness,
  actorId: string
): Promise<ShownRatingChange | null> {
  const ui = await actorUi(s, actorId);
  for (const handle of [
    Handles.puzzleFeedSummaryDelta,
    Handles.puzzleFeedRatingChange,
  ]) {
    const node = ui.get(handle);
    if (!(await node.isVisible())) continue;
    const text = stripProbe(await node.text());
    if (text === 'Same rating') return 'unchanged';
    const match = /^([+\-−])?(\d+)$/.exec(text);
    if (match === null) return text.length > 0 ? 'unrated' : null;
    if (match[2] === '0') return 'unchanged';
    return match[1] === '+' ? 'raised' : 'lowered';
  }
  const unrated = ui.get(Handles.puzzleFeedUnratedLabel);
  return (await unrated.isVisible()) ? 'unrated' : null;
}

export async function isPuzzleUnratedShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  return ui.get(Handles.puzzleFeedUnratedLabel).isVisible();
}

export async function isPuzzleOwnRatingShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const node = ui.get(Handles.puzzleFeedBoardElo);
  return (await node.isVisible()) && /\d/.test(stripProbe(await node.text()));
}

export async function isPuzzleThemesShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const node = ui.get(Handles.puzzleFeedPuzzleThemes);
  return (await node.isVisible()) && stripProbe(await node.text()).length > 0;
}

export async function readDeviceHaptics(
  s: ProductHarness,
  actorId: string
): Promise<readonly string[]> {
  const actor = s.actors.get(actorId);
  if (actor !== undefined) {
    return await actor.device.hapticCalls();
  }
  const env = await s.harness.client(actorId);
  if (!isRecordingHaptics(env.haptics))
    throw new Error(`${actorId} does not record its haptics`);
  return [...env.haptics.calls];
}

export async function readPuzzleStartsLeft(
  s: ProductHarness,
  actorId: string
): Promise<number | null> {
  const ui = await actorUi(s, actorId);
  const node = ui.get('puzzle-feed-remaining-today');
  if (!(await node.isVisible())) return null;
  const text = await node.text().catch((error: unknown) => {
    if (error instanceof ElementNotFoundError) return null;
    throw error;
  });
  const match = text?.match(/^\s*(\d+)/);
  return match === null || match === undefined ? null : Number(match[1]);
}
