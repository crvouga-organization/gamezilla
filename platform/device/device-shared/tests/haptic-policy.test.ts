import { expect, test } from 'bun:test';
import {
  createPolicedHaptics,
  IMPACT_QUIET_MS,
  OUTCOME_REPEAT_MS,
  SELECTION_QUIET_MS,
} from '@platform/device-shared/haptic-policy';
import type { HapticKind } from '@platform/device-shared/haptics';
import {
  createRecordingHaptics,
  HAPTIC_KINDS,
  isRecordingHaptics,
  noopHaptics,
} from '@platform/device-shared/haptics';

type Trigger = { readonly kind: HapticKind; readonly at: number };

test('device observations include only the haptics delivered after throttling', () => {
  const clock = { now: () => 0 };
  const port = createPolicedHaptics(createRecordingHaptics(), clock);
  if (!isRecordingHaptics(port)) throw new Error('Lost device recording');
  port.error();
  port.error();
  port.success();
  expect(port.calls).toEqual(['error', 'success']);
  port.clear();
  expect(port.calls).toEqual([]);
  expect(isRecordingHaptics(createPolicedHaptics(noopHaptics(), clock))).toBe(
    false
  );
});

function replay(triggers: readonly Trigger[]): readonly Trigger[] {
  const recording = createRecordingHaptics();
  let now = 0;
  const policed = createPolicedHaptics(recording, { now: () => now });
  const delivered: Trigger[] = [];
  for (const trigger of triggers) {
    now = trigger.at;
    const before = recording.calls.length;
    policed[trigger.kind]();
    if (recording.calls.length > before) delivered.push(trigger);
  }
  return delivered;
}

const KINDS: readonly HapticKind[] = ['selection', 'light', 'success', 'error'];
const GAPS = [
  0,
  IMPACT_QUIET_MS - 1,
  IMPACT_QUIET_MS,
  SELECTION_QUIET_MS - 1,
  SELECTION_QUIET_MS,
  OUTCOME_REPEAT_MS - 1,
  OUTCOME_REPEAT_MS,
];

function extendScript(shorter: readonly Trigger[]): Trigger[][] {
  const last = shorter.at(-1)?.at ?? 0;
  return KINDS.flatMap((kind) =>
    GAPS.map((gap) => [...shorter, { kind, at: last + gap }])
  );
}

function* everyScript(length: number): Generator<readonly Trigger[]> {
  let scripts: Trigger[][] = [[]];
  for (const _step of Array.from({ length })) {
    scripts = scripts.flatMap(extendScript);
  }
  yield* scripts;
}

test('the first trigger of any kind is always delivered', () => {
  for (const kind of HAPTIC_KINDS) {
    expect(replay([{ kind, at: 0 }])).toHaveLength(1);
  }
});

test('a burst of selections while dragging produces one tick per quiet window', () => {
  const burst = Array.from({ length: 10 }, (_, i) => ({
    kind: 'selection' as const,
    at: i * 10,
  }));
  expect(replay(burst).map((t) => t.at)).toEqual([0, 60]);
});

test('impacts throttle per kind at the impact window and different impacts or outcomes still fire', () => {
  expect(
    replay([
      { kind: 'light', at: 0 },
      { kind: 'light', at: IMPACT_QUIET_MS - 1 },
      { kind: 'medium', at: 10 },
      { kind: 'heavy', at: 20 },
      { kind: 'success', at: 25 },
      { kind: 'light', at: IMPACT_QUIET_MS },
    ]).map((t) => `${t.kind}@${t.at}`)
  ).toEqual([
    'light@0',
    'medium@10',
    'heavy@20',
    'success@25',
    `light@${IMPACT_QUIET_MS}`,
  ]);
});

test('a repeated outcome inside the repeat window is dropped but a different outcome is kept', () => {
  expect(
    replay([
      { kind: 'success', at: 0 },
      { kind: 'success', at: 100 },
      { kind: 'warning', at: 110 },
      { kind: 'warning', at: 200 },
      { kind: 'error', at: 120 },
      { kind: 'success', at: OUTCOME_REPEAT_MS },
    ]).map((t) => `${t.kind}@${t.at}`)
  ).toEqual([
    'success@0',
    'warning@110',
    'error@120',
    `success@${OUTCOME_REPEAT_MS}`,
  ]);
});

function isImpact(kind: HapticKind): boolean {
  return kind === 'light' || kind === 'medium' || kind === 'heavy';
}

function selectionSpacingHolds(delivered: readonly Trigger[]): boolean {
  return delivered.every((trigger, index) => {
    const previous = delivered[index - 1];
    return (
      trigger.kind !== 'selection' ||
      previous === undefined ||
      trigger.at - previous.at >= SELECTION_QUIET_MS
    );
  });
}

function impactSpacingHolds(delivered: readonly Trigger[]): boolean {
  return delivered.every((trigger, index) => {
    if (!isImpact(trigger.kind)) return true;
    const sameKind = delivered
      .slice(0, index)
      .findLast((entry) => entry.kind === trigger.kind);
    return (
      sameKind === undefined || trigger.at - sameKind.at >= IMPACT_QUIET_MS
    );
  });
}

function outcomeSpacingHolds(delivered: readonly Trigger[]): boolean {
  return delivered.every((trigger, index) => {
    if (trigger.kind === 'selection' || isImpact(trigger.kind)) return true;
    const sameKind = delivered
      .slice(0, index)
      .findLast((entry) => entry.kind === trigger.kind);
    return (
      sameKind === undefined || trigger.at - sameKind.at >= OUTCOME_REPEAT_MS
    );
  });
}

test('over every ordering of up to three triggers, delivery never repeats faster than the policy allows', () => {
  for (let length = 1; length <= 3; length++) {
    for (const script of everyScript(length)) {
      const delivered = replay(script);
      expect(selectionSpacingHolds(delivered)).toBe(true);
      expect(impactSpacingHolds(delivered)).toBe(true);
      expect(outcomeSpacingHolds(delivered)).toBe(true);
      expect(delivered[0]).toBe(script[0]);
    }
  }
});
