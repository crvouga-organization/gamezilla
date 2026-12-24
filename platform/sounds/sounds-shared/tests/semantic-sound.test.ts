import { describe, expect, test } from 'bun:test';
import { createFeedbackState, decideFeedback } from '../src/feedback-decision';
import { SEMANTIC_COMPARISON_PAIRS } from '../src/feedback-taxonomy';
import {
  computeSemanticEffectiveVolume,
  inspectSemanticEvent,
  SEMANTIC_EVENT_IDS,
  SEMANTIC_SOUND_TIERS,
  SEMANTIC_TIER_SPECS,
  semanticBusFor,
  semanticSpecFor,
} from '../src/semantic-sound';
import { sounds } from '../src/sounds.generated';
import {
  linearGainToDecibels,
  perceptualVolumeGain,
} from '../src/volume-curve';

describe('perceptual volume scaling', () => {
  test('maps 0 -> 0, 1 -> 1, increases monotonically, and puts 50% near -12 dB', () => {
    expect(perceptualVolumeGain(0)).toBe(0);
    expect(perceptualVolumeGain(-0.5)).toBe(0);
    expect(perceptualVolumeGain(1)).toBe(1);
    expect(perceptualVolumeGain(1.5)).toBe(1);
    expect(linearGainToDecibels(perceptualVolumeGain(0.5))).toBeCloseTo(
      -12.0,
      1
    );
    const levels = [0, 0.1, 0.25, 0.5, 0.75, 1];
    for (let i = 1; i < levels.length; i += 1) {
      expect(perceptualVolumeGain(levels[i] ?? 0)).toBeGreaterThan(
        perceptualVolumeGain(levels[i - 1] ?? 0)
      );
    }
  });
});

describe('semantic tier hierarchy and routing', () => {
  test('tier gains and ranks increase strictly monotonically from silent to celebration', () => {
    for (let i = 1; i < SEMANTIC_SOUND_TIERS.length; i += 1) {
      const prevTier = SEMANTIC_SOUND_TIERS[i - 1];
      const currTier = SEMANTIC_SOUND_TIERS[i];
      if (prevTier === undefined || currTier === undefined) continue;
      const prev = SEMANTIC_TIER_SPECS[prevTier];
      const curr = SEMANTIC_TIER_SPECS[currTier];
      expect(curr.rank).toBeGreaterThan(prev.rank);
      expect(curr.gain).toBeGreaterThan(prev.gain);
      expect(curr.relativeDb).toBeGreaterThan(prev.relativeDb);
    }
  });

  test('silent tier matches null event mappings and audible tiers match non-null mappings', () => {
    for (const event of SEMANTIC_EVENT_IDS) {
      const spec = semanticSpecFor(event);
      const family = sounds.forEvent(event);
      if (spec.tier === 'silent') expect(family).toBeNull();
      else expect(family).not.toBeNull();
    }
  });

  test('every ui.* event routes to interface and every game.* event routes to effects', () => {
    for (const event of SEMANTIC_EVENT_IDS) {
      if (event.startsWith('ui.')) {
        expect(semanticBusFor(event)).toBe('interface');
      } else if (event.startsWith('game.')) {
        expect(semanticBusFor(event)).toBe('effects');
      } else {
        expect(semanticBusFor(event)).toBe('ambience');
      }
    }
  });
});

describe('semantic bus isolation', () => {
  test('muting interface sounds silences UI confirms, errors, and notifications without muting gameplay', () => {
    const state = createFeedbackState(1);
    const ctx = {
      theme: 'dark' as const,
      masterMuted: false,
      masterVolume: 1,
      busMuted: { interface: true, effects: false, ambience: false },
      busVolume: { interface: 1, effects: 1, ambience: 1 },
      speechActive: false,
      foreground: true,
      reducedMotion: false,
      respectReducedMotion: true,
      canPlayCues: true,
    };
    for (const uiEvent of [
      'ui.confirm',
      'ui.error',
      'ui.warning',
      'ui.notification',
      'ui.connection-lost',
    ] as const) {
      const res = decideFeedback(state, { event: uiEvent, atMs: 1000 }, ctx);
      expect(res.outcome).toBe('skip');
      expect(res.reason).toBe('bus-muted');
    }
    const gameMove = decideFeedback(
      state,
      { event: 'game.move', atMs: 1000 },
      ctx
    );
    expect(gameMove.outcome).toBe('play');
    expect(gameMove.commands[0]?.bus).toBe('effects');
  });
});

describe('semantic action-sound fit', () => {
  test('UI error and game.refused play at identical balanced acoustic levels', () => {
    const uiError = inspectSemanticEvent('ui.error');
    const gameRefused = inspectSemanticEvent('game.refused');
    expect(uiError.soundId).toBe('ui.switch.error');
    expect(gameRefused.soundId).toBe('ui.switch.error');
    expect(uiError.effectiveGain).toBeCloseTo(gameRefused.effectiveGain, 4);
    expect(uiError.effectiveRmsDb).toBeCloseTo(
      gameRefused.effectiveRmsDb ?? 0,
      1
    );
  });

  test('slider commit uses settle, destructive outcomes use destructive latch, and pairs are valid', () => {
    expect(inspectSemanticEvent('ui.commit').soundId).toBe('ui.switch.settle');
    expect(inspectSemanticEvent('ui.delete').soundId).toBe(
      'ui.switch.destructive'
    );
    expect(inspectSemanticEvent('ui.space-left').soundId).toBe(
      'ui.switch.destructive'
    );
    expect(inspectSemanticEvent('ui.delete').soundId).not.toBe(
      inspectSemanticEvent('ui.success').soundId
    );
    expect(SEMANTIC_COMPARISON_PAIRS.length).toBeGreaterThanOrEqual(10);
    for (const pair of SEMANTIC_COMPARISON_PAIRS) {
      for (const event of pair.events) {
        expect(semanticSpecFor(event).event).toBe(event);
      }
    }
    const full = computeSemanticEffectiveVolume({
      event: 'ui.error',
      familyGain: 0.5623,
      masterVolume: 1,
      busVolume: 1,
      speechActive: false,
    });
    const half = computeSemanticEffectiveVolume({
      event: 'ui.error',
      familyGain: 0.5623,
      masterVolume: 0.5,
      busVolume: 1,
      speechActive: false,
    });
    expect(full).toBeCloseTo(0.5623 * SEMANTIC_TIER_SPECS.attention.gain, 4);
    expect(half).toBeCloseTo(full * 0.25, 4);
  });
});
