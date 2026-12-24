import type { Clock } from '@platform/clock-shared/types';
import type { HapticKind, HapticsPort } from './haptics';
import { buildHapticsPort, isRecordingHaptics } from './haptics';

export const SELECTION_QUIET_MS = 60;
export const IMPACT_QUIET_MS = 40;
export const OUTCOME_REPEAT_MS = 250;

type ImpactKind = 'light' | 'medium' | 'heavy';
type OutcomeKind = 'success' | 'warning' | 'error';

function isImpactKind(kind: HapticKind): kind is ImpactKind {
  return kind === 'light' || kind === 'medium' || kind === 'heavy';
}

export function createPolicedHaptics(
  port: HapticsPort,
  clock: Clock
): HapticsPort {
  let lastAnyAt = Number.NEGATIVE_INFINITY;
  const lastImpactAt: Record<ImpactKind, number> = {
    light: Number.NEGATIVE_INFINITY,
    medium: Number.NEGATIVE_INFINITY,
    heavy: Number.NEGATIVE_INFINITY,
  };
  const lastOutcomeAt: Record<OutcomeKind, number> = {
    success: Number.NEGATIVE_INFINITY,
    warning: Number.NEGATIVE_INFINITY,
    error: Number.NEGATIVE_INFINITY,
  };
  const deliver = (kind: HapticKind): void => {
    const now = clock.now();
    if (kind === 'selection') {
      if (now - lastAnyAt < SELECTION_QUIET_MS) return;
    } else if (isImpactKind(kind)) {
      if (now - lastImpactAt[kind] < IMPACT_QUIET_MS) return;
      lastImpactAt[kind] = now;
    } else {
      if (now - lastOutcomeAt[kind] < OUTCOME_REPEAT_MS) return;
      lastOutcomeAt[kind] = now;
    }
    lastAnyAt = now;
    port[kind]();
  };
  return {
    ...(isRecordingHaptics(port)
      ? { calls: port.calls, clear: () => port.clear() }
      : {}),
    ...buildHapticsPort(deliver),
  };
}
