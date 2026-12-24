export const HAPTIC_KINDS = [
  'selection',
  'light',
  'medium',
  'heavy',
  'success',
  'warning',
  'error',
] as const;

export type HapticKind = (typeof HAPTIC_KINDS)[number];

export type HapticsPort = Readonly<Record<HapticKind, () => void>>;

export function buildHapticsPort(
  dispatch: (kind: HapticKind) => void
): HapticsPort {
  return {
    selection: () => dispatch('selection'),
    light: () => dispatch('light'),
    medium: () => dispatch('medium'),
    heavy: () => dispatch('heavy'),
    success: () => dispatch('success'),
    warning: () => dispatch('warning'),
    error: () => dispatch('error'),
  };
}

const NOOP = (): void => undefined;

export function noopHaptics(): HapticsPort {
  return {
    selection: NOOP,
    light: NOOP,
    medium: NOOP,
    heavy: NOOP,
    success: NOOP,
    warning: NOOP,
    error: NOOP,
  };
}

export function createGatedHaptics(
  resolve: () => HapticsPort,
  enabled: () => boolean
): HapticsPort {
  return buildHapticsPort((kind) => {
    if (enabled()) resolve()[kind]();
  });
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
    ...buildHapticsPort((kind) => {
      calls.push(kind);
      inner[kind]();
    }),
  };
}

export function createRecordingHaptics(): RecordingHaptics {
  const calls: HapticKind[] = [];
  return {
    calls,
    clear: () => {
      calls.length = 0;
    },
    ...buildHapticsPort((kind) => {
      calls.push(kind);
    }),
  };
}

export const HAPTIC_PATTERNS: Readonly<Record<HapticKind, readonly number[]>> =
  {
    selection: [6],
    light: [10],
    medium: [18],
    heavy: [30],
    success: [14, 45, 24],
    warning: [22, 40, 14],
    error: [30, 40, 30],
  };

export type Vibrator = {
  readonly vibrate: (pattern: readonly number[]) => boolean;
};

export function createVibrationHaptics(vibrator: Vibrator): HapticsPort {
  return buildHapticsPort((kind) => {
    vibrator.vibrate(HAPTIC_PATTERNS[kind]);
  });
}
