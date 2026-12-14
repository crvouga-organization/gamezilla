import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { HapticKind, HapticsPort } from './haptics';
import { isRecordingHaptics, triggerHaptic } from './haptics';

export const SELECTION_QUIET_MS = 60;
export const OUTCOME_REPEAT_MS = 250;

export function createPolicedHaptics(
  port: HapticsPort,
  clock: Clock
): HapticsPort {
  let lastAnyAt = Number.NEGATIVE_INFINITY;
  const lastOutcomeAt: Record<'warning' | 'success' | 'error', number> = {
    warning: Number.NEGATIVE_INFINITY,
    success: Number.NEGATIVE_INFINITY,
    error: Number.NEGATIVE_INFINITY,
  };
  const deliver = (kind: HapticKind): void => {
    const now = clock.now();
    if (kind === 'selection' || kind === 'impact') {
      if (now - lastAnyAt < SELECTION_QUIET_MS) return;
    } else {
      if (now - lastOutcomeAt[kind] < OUTCOME_REPEAT_MS) return;
      lastOutcomeAt[kind] = now;
    }
    lastAnyAt = now;
    triggerHaptic(port, kind);
  };
  return {
    ...(isRecordingHaptics(port)
      ? { calls: port.calls, clear: () => port.clear() }
      : {}),
    selection: () => deliver('selection'),
    impact: () => deliver('impact'),
    warning: () => deliver('warning'),
    success: () => deliver('success'),
    error: () => deliver('error'),
  };
}
