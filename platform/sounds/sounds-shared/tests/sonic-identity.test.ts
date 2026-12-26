import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  isSonicLayer,
  SONIC_LAYERS,
  SONIC_MASTER,
  SONIC_SPEECH,
} from '../src/sonic-identity';
import { SOUND_PRESETS } from '../src/sound-presets';
import { sounds } from '../src/sounds.generated';

type LockedSlot = {
  readonly slot: number;
  readonly license: string;
  readonly durationMs: number;
  readonly peakDecibels: number;
  readonly loudnessDecibels: number;
};

type LockedFamily = {
  readonly preset: keyof typeof SOUND_PRESETS;
  readonly slots: readonly LockedSlot[];
};

function isLockedSlot(value: unknown): value is LockedSlot {
  return (
    typeof value === 'object' &&
    value !== null &&
    'slot' in value &&
    typeof value.slot === 'number' &&
    'license' in value &&
    typeof value.license === 'string' &&
    hasLockedMeasurements(value)
  );
}

function hasLockedMeasurements(value: object): boolean {
  return (
    'durationMs' in value &&
    typeof value.durationMs === 'number' &&
    'peakDecibels' in value &&
    typeof value.peakDecibels === 'number' &&
    'loudnessDecibels' in value &&
    typeof value.loudnessDecibels === 'number'
  );
}

function parseLockedFamily(value: unknown): LockedFamily | null {
  if (typeof value !== 'object' || value === null) return null;
  if (!('preset' in value) || !('slots' in value)) return null;
  if (typeof value.preset !== 'string' || !Array.isArray(value.slots)) {
    return null;
  }
  if (!value.slots.every(isLockedSlot)) {
    throw new Error(`Invalid sound slot for preset ${value.preset}`);
  }
  const preset = Object.keys(SOUND_PRESETS).find(
    (key): key is keyof typeof SOUND_PRESETS => key === value.preset
  );
  return preset === undefined ? null : { preset, slots: value.slots };
}

function readLockFamilies(): ReadonlyArray<readonly [string, LockedFamily]> {
  const text = readFileSync(
    path.resolve(import.meta.dir, '../sounds.lock.json'),
    'utf8'
  );
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || !('sounds' in parsed)) {
    throw new Error('Invalid sounds.lock.json');
  }
  if (typeof parsed.sounds !== 'object' || parsed.sounds === null) {
    throw new Error('Invalid sounds.lock.json');
  }
  const result: Array<readonly [string, LockedFamily]> = [];
  for (const [id, value] of Object.entries(parsed.sounds)) {
    const family = parseLockedFamily(value);
    if (family !== null) result.push([id, family]);
  }
  return result;
}

const lockedFamilies = readLockFamilies();

describe('sonic identity: mastering', () => {
  test('every sound belongs to a named layer', () => {
    for (const id of sounds.ids) {
      const family = sounds.get(id);
      expect({ id, named: isSonicLayer(family.layer) }).toEqual({
        id,
        named: true,
      });
    }
  });

  test('no sound slot outlasts its preset layer', () => {
    for (const [id, family] of lockedFamilies) {
      const limit = SOUND_PRESETS[family.preset].edit.maxDurationMs;
      for (const slot of family.slots) {
        expect({
          id,
          slot: slot.slot,
          tooLong: slot.durationMs > limit,
        }).toEqual({
          id,
          slot: slot.slot,
          tooLong: false,
        });
      }
    }
  });

  test('every sound slot sits at its preset target loudness', () => {
    for (const [id, family] of lockedFamilies) {
      const target = SOUND_PRESETS[family.preset].edit.targetLoudnessDb;
      for (const slot of family.slots) {
        const offset = Math.abs(slot.loudnessDecibels - target);
        expect({
          id,
          slot: slot.slot,
          withinTolerance: offset <= SONIC_MASTER.loudnessToleranceDecibels,
        }).toEqual({ id, slot: slot.slot, withinTolerance: true });
      }
    }
  });

  test('no sound slot peaks above the ceiling', () => {
    for (const [id, family] of lockedFamilies) {
      for (const slot of family.slots) {
        expect({
          id,
          slot: slot.slot,
          clips: slot.peakDecibels > SONIC_MASTER.peakCeilingDecibels,
        }).toEqual({ id, slot: slot.slot, clips: false });
      }
    }
  });
});

describe('sonic identity: loudness hierarchy', () => {
  test('UI touches and controls sit well below warnings and celebrations, while gameplay sits cleanly present in the middle', () => {
    const chromeLayers = ['touch', 'control'] as const;
    for (const layer of chromeLayers) {
      expect(SONIC_LAYERS[layer].loudnessDecibels).toBeLessThanOrEqual(
        SONIC_LAYERS.feedback.loudnessDecibels - 6
      );
      expect(SONIC_LAYERS[layer].loudnessDecibels).toBeLessThanOrEqual(
        SONIC_LAYERS.reward.loudnessDecibels - 10
      );
    }
    expect(SONIC_LAYERS.play.loudnessDecibels).toBeGreaterThanOrEqual(
      SONIC_LAYERS.music.loudnessDecibels + 6
    );
    expect(SONIC_LAYERS.play.loudnessDecibels).toBeGreaterThanOrEqual(
      SONIC_LAYERS.touch.loudnessDecibels + 4
    );
    expect(SONIC_LAYERS.play.loudnessDecibels).toBeLessThanOrEqual(
      SONIC_LAYERS.feedback.loudnessDecibels - 3
    );
    expect(SONIC_LAYERS.play.loudnessDecibels).toBeLessThanOrEqual(
      SONIC_LAYERS.reward.loudnessDecibels - 6
    );
  });

  test('companion speech is calibrated to stay calm and never overpower gameplay', () => {
    const effectiveSpeechDb =
      SONIC_SPEECH.sourceLoudnessDecibels +
      20 * Math.log10(SONIC_SPEECH.playbackGain);
    expect(
      Math.abs(effectiveSpeechDb - SONIC_SPEECH.loudnessDecibels)
    ).toBeLessThanOrEqual(1);
    expect(effectiveSpeechDb).toBeLessThanOrEqual(
      SONIC_LAYERS.play.loudnessDecibels - 2
    );
    expect(effectiveSpeechDb).toBeGreaterThanOrEqual(
      SONIC_LAYERS.touch.loudnessDecibels
    );
    expect(effectiveSpeechDb).toBeLessThan(
      SONIC_LAYERS.feedback.loudnessDecibels
    );
    expect(SONIC_SPEECH.peakCeilingDecibels).toBeLessThanOrEqual(-2);
    expect(SONIC_SPEECH.playbackGain).toBeGreaterThan(0);
    expect(SONIC_SPEECH.playbackGain).toBeLessThan(1);
  });
});

describe('sonic identity: provenance', () => {
  test('every sound slot is CC0-1.0 or project-original with valid redistribution rights', () => {
    for (const [id, family] of lockedFamilies) {
      for (const slot of family.slots) {
        const allowed =
          slot.license === 'CC0-1.0' || slot.license === 'PROJECT-ORIGINAL';
        expect({ id, slot: slot.slot, allowed }).toEqual({
          id,
          slot: slot.slot,
          allowed: true,
        });
      }
    }
  });
});
