import { describe, expect, test } from 'bun:test';
import {
  createGatedHaptics,
  createRecordingHaptics,
  createVibrationHaptics,
  HAPTIC_KINDS,
  HAPTIC_PATTERNS,
  noopHaptics,
  recordHaptics,
} from '@platform/device-shared/haptics';

describe('haptics', () => {
  test('recording port captures all seven kinds in order', () => {
    const h = createRecordingHaptics();
    for (const kind of HAPTIC_KINDS) h[kind]();
    expect(h.calls).toEqual([...HAPTIC_KINDS]);
    h.clear();
    expect(h.calls).toEqual([]);
  });

  test('recordHaptics forwards every kind to inner port', () => {
    const inner = createRecordingHaptics();
    const wrapped = recordHaptics(inner);
    for (const kind of HAPTIC_KINDS) wrapped[kind]();
    expect(wrapped.calls).toEqual([...HAPTIC_KINDS]);
    expect(inner.calls).toEqual([...HAPTIC_KINDS]);
  });

  test('vibration port maps every kind to its vibration pattern', () => {
    const patterns: (readonly number[])[] = [];
    const h = createVibrationHaptics({
      vibrate: (p) => {
        patterns.push(p);
        return true;
      },
    });
    for (const kind of HAPTIC_KINDS) h[kind]();
    expect(patterns).toEqual(HAPTIC_KINDS.map((kind) => HAPTIC_PATTERNS[kind]));
  });

  test('gated haptics forwards only when enabled', () => {
    const inner = createRecordingHaptics();
    let enabled = true;
    const gated = createGatedHaptics(
      () => inner,
      () => enabled
    );
    gated.medium();
    enabled = false;
    gated.heavy();
    gated.success();
    enabled = true;
    gated.warning();
    expect(inner.calls).toEqual(['medium', 'warning']);
  });

  test('noop port does nothing for any kind', () => {
    const h = noopHaptics();
    expect(() => {
      for (const kind of HAPTIC_KINDS) h[kind]();
    }).not.toThrow();
  });
});
