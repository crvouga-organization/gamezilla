import { describe, expect, test } from 'bun:test';
import { soundManifest } from '@pkgs/sounds-shared-ts/manifest';
import {
  isSonicLayer,
  SONIC_LAYER_NAMES,
  SONIC_LAYERS,
  SONIC_MASTER,
  SONIC_SPEECH,
} from '@pkgs/sounds-shared-ts/sonic-identity';

describe('sonic identity: mastering', () => {
  test('every sound belongs to a named layer', () => {
    for (const entry of soundManifest) {
      expect({ id: entry.id, named: isSonicLayer(entry.layer) }).toEqual({
        id: entry.id,
        named: true,
      });
    }
  });

  test('no sound outlasts its layer', () => {
    for (const entry of soundManifest) {
      const limit = SONIC_LAYERS[entry.layer].maxDurationMs;
      expect({ id: entry.id, tooLong: entry.durationMs > limit }).toEqual({
        id: entry.id,
        tooLong: false,
      });
    }
  });

  test('every sound sits at its layer loudness', () => {
    for (const entry of soundManifest) {
      const target = SONIC_LAYERS[entry.layer].loudnessDecibels;
      const offset = Math.abs(entry.loudnessDecibels - target);
      expect({
        id: entry.id,
        withinTolerance: offset <= SONIC_MASTER.loudnessToleranceDecibels,
      }).toEqual({ id: entry.id, withinTolerance: true });
    }
  });

  test('no sound peaks above the ceiling', () => {
    for (const entry of soundManifest) {
      expect({
        id: entry.id,
        clips: entry.peakDecibels > SONIC_MASTER.peakCeilingDecibels,
      }).toEqual({ id: entry.id, clips: false });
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
  test('every sound plays at the level it was mastered to', () => {
    for (const entry of soundManifest) {
      expect({ id: entry.id, volume: entry.volume }).toEqual({
        id: entry.id,
        volume: 1,
      });
    }
  });

  test('every layer has at least one sound', () => {
    for (const layer of SONIC_LAYER_NAMES) {
      const members = soundManifest.filter((entry) => entry.layer === layer);
      expect({ layer, populated: members.length > 0 }).toEqual({
        layer,
        populated: true,
      });
    }
  });

  test('every sound is original or released for unrestricted reuse', () => {
    for (const entry of soundManifest) {
      expect({ id: entry.id, license: entry.license }).toEqual({
        id: entry.id,
        license: 'CC0-1.0',
      });
    }
  });
});
