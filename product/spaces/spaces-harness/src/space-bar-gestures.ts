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
