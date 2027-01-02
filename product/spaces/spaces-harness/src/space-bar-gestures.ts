import { Handles } from '@product/test-ids-shared/handles';
import type { HarnessActor } from '@product/test-world-harness/harness';

const RESULT_CHECK_SLICE_MS = 1_500;
const MAX_CAUSE_DEPTH = 4;

function isTimeoutWait(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (!(current instanceof Error)) return false;
    if (current.name === 'TimeoutError') return true;
    if (
      current.name === 'UiTestError' &&
      /timed?\s*out/i.test(current.message)
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

export async function dismissGameResult(
  ui: HarnessActor['ui'],
  timeoutMs: number
): Promise<boolean> {
  const close = ui.get('game-result-close');
  if (!(await close.isVisible())) return false;
  await close.tap({ timeoutMs });
  await close.expect.hidden({ timeoutMs });
  return true;
}

export async function tapSpaceBarControl(
  ui: HarnessActor['ui'],
  handle: string,
  timeoutMs: number
): Promise<void> {
  await dismissGameResult(ui, timeoutMs);
  const control = ui.get(handle);
  const attempts = Math.max(1, Math.ceil(timeoutMs / RESULT_CHECK_SLICE_MS));
  let remaining = timeoutMs;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const slice = Math.min(remaining, RESULT_CHECK_SLICE_MS);
    try {
      await control.tap({ timeoutMs: slice });
      return;
    } catch (error) {
      if (await dismissGameResult(ui, timeoutMs)) {
        await control.tap({ timeoutMs });
        return;
      }
      remaining -= slice;
      if (remaining <= 0 || !isTimeoutWait(error)) throw error;
    }
  }
}

export async function closeSpaceSheet(
  ui: HarnessActor['ui'],
  timeoutMs: number
): Promise<void> {
  const close = ui.get(Handles.spaceMembersClose);
  await close.tap({ timeoutMs });
  await close.expect.hidden({ timeoutMs });
}

export async function openSpaceSettings(
  ui: HarnessActor['ui'],
  timeoutMs: number
): Promise<void> {
  const settings = ui.get(Handles.spaceManagementTabs);
  if (await settings.isVisible()) return;
  if (await ui.get(Handles.spaceMembersClose).isVisible())
    await closeSpaceSheet(ui, timeoutMs);
  await tapSpaceBarControl(ui, Handles.spaceSettings, timeoutMs);
  await settings.expect.visible({ timeoutMs });
}

/** Looks inside Space settings, then puts back whatever was open before. */
export async function readInSpaceSettings<T>(
  ui: HarnessActor['ui'],
  timeoutMs: number,
  read: () => Promise<T>
): Promise<T> {
  const inSettings = await ui.get(Handles.spaceManagementTabs).isVisible();
  const inPeople =
    !inSettings && (await ui.get(Handles.spaceMembersClose).isVisible());
  await openSpaceSettings(ui, timeoutMs);
  const found = await read();
  if (inSettings) return found;
  await closeSpaceSheet(ui, timeoutMs);
  if (inPeople) {
    await ui.get(Handles.spaceMembersButton).tap({ timeoutMs });
    await ui.get(Handles.spaceMembersClose).expect.visible({ timeoutMs });
  }
  return found;
}

export type SpaceEnd = 'stop' | 'leave';

const SPACE_ENDS = {
  stop: {
    choose: Handles.spaceStop,
    confirm: Handles.spaceStopConfirm,
    ended: [Handles.spaceStopped],
  },
  leave: {
    choose: Handles.spaceLeave,
    confirm: Handles.spaceLeaveConfirm,
    ended: [Handles.spaceJoinPrompt, Handles.spaceJoin, Handles.spaceStopped],
  },
} as const;

/** Whether Space settings, or the offline join screen, offers this way out. */
export async function spaceEndOffered(
  ui: HarnessActor['ui'],
  end: SpaceEnd,
  timeoutMs: number
): Promise<boolean> {
  const choice = ui.get(SPACE_ENDS[end].choose);
  if (await choice.isVisible()) return true;
  if (
    !(await ui.get(Handles.spaceSettings).isVisible()) &&
    !(await ui.get(Handles.spaceMembersClose).isVisible())
  )
    return false;
  return readInSpaceSettings(ui, timeoutMs, () => choice.isVisible());
}

export function expectSpaceEndOffered(
  ui: HarnessActor['ui'],
  end: SpaceEnd,
  timeoutMs: number
): Promise<void> {
  return readInSpaceSettings(ui, timeoutMs, () =>
    ui.get(SPACE_ENDS[end].choose).expect.visible({ timeoutMs })
  );
}

/**
 * Chooses Stop or Leave space. The app asks first only when people or
 * progress would be lost, so this says which of the two happened.
 */
export async function chooseSpaceEnd(
  ui: HarnessActor['ui'],
  end: SpaceEnd,
  timeoutMs: number
): Promise<'confirming' | 'ended'> {
  const { choose, confirm, ended } = SPACE_ENDS[end];
  await dismissGameResult(ui, timeoutMs);
  const choice = ui.get(choose);
  if (!(await choice.isVisible())) await openSpaceSettings(ui, timeoutMs);
  await tapSpaceBarControl(ui, choose, timeoutMs);
  await ui.get(confirm).wait('visible', { timeoutMs, visibleOr: ended });
  await choice.wait('hidden', { timeoutMs, visibleOr: [confirm] });
  return (await ui.get(confirm).isVisible()) ? 'confirming' : 'ended';
}
