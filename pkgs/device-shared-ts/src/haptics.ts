export type HapticKind =
  | 'selection'
  | 'impact'
  | 'warning'
  | 'success'
  | 'error';

export type HapticsPort = {
  readonly selection: () => void;
  readonly impact?: () => void;
  readonly warning?: () => void;
  readonly success: () => void;
  readonly error: () => void;
};

export function triggerHaptic(port: HapticsPort, kind: HapticKind): void {
  if (kind === 'impact') {
    (port.impact ?? port.selection)();
    return;
  }
  if (kind === 'warning') {
    (port.warning ?? port.error)();
    return;
  }
  port[kind]();
}

export function noopHaptics(): HapticsPort {
  return {
    selection: () => {},
    impact: () => {},
    warning: () => {},
    success: () => {},
    error: () => {},
  };
}

export type RecordingHaptics = HapticsPort & {
  readonly calls: readonly HapticKind[];
  readonly clear: () => void;
};

export function isRecordingHaptics(
  port: HapticsPort
): port is RecordingHaptics {
  return (
    'calls' in port &&
    Array.isArray(port.calls) &&
    'clear' in port &&
    typeof port.clear === 'function'
  );
}

export function recordHaptics(inner: HapticsPort): RecordingHaptics {
  const calls: HapticKind[] = [];
  return {
    calls,
    clear: () => {
      calls.length = 0;
    },
    selection: () => {
      calls.push('selection');
      inner.selection();
    },
    impact: () => {
      calls.push('impact');
      (inner.impact ?? inner.selection)();
    },
    warning: () => {
      calls.push('warning');
      (inner.warning ?? inner.error)();
    },
    success: () => {
      calls.push('success');
      inner.success();
    },
    error: () => {
      calls.push('error');
      inner.error();
    },
  };
}

export function createRecordingHaptics(): RecordingHaptics {
  const calls: HapticKind[] = [];
  return {
    calls,
    clear: () => {
      calls.length = 0;
    },
    selection: () => {
      calls.push('selection');
    },
    impact: () => {
      calls.push('impact');
    },
    warning: () => {
      calls.push('warning');
    },
    success: () => {
      calls.push('success');
    },
    error: () => {
      calls.push('error');
    },
  };
}

export const HAPTIC_PATTERNS: Readonly<Record<HapticKind, readonly number[]>> =
  {
    selection: [8],
    impact: [12],
    warning: [20, 30],
    success: [20],
    error: [30, 40, 30],
  };

export type Vibrator = {
  readonly vibrate: (pattern: readonly number[]) => boolean;
};

export function createVibrationHaptics(vibrator: Vibrator): HapticsPort {
  const fire = (kind: HapticKind): void => {
    vibrator.vibrate(HAPTIC_PATTERNS[kind]);
  };
  return {
    selection: () => fire('selection'),
    impact: () => fire('impact'),
    warning: () => fire('warning'),
    success: () => fire('success'),
    error: () => fire('error'),
  };
}
