import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createGameCuePort,
  GAME_CUE_COOLDOWN_MS,
} from '@platform/game-sensory-client/testing';
import { sounds } from '@platform/sounds-shared/sounds.generated';
import type { GameCue } from '@platform/turn-game-shared/game-cue';
import { SUCCESS_LADDER_STEPS } from '../src/success-ladder';

const CLIMBS: readonly GameCue[] = [
  'pair-connected',
  'word-accepted',
  'crate-home',
  'puzzle-correct',
  'combo',
];

const SLOT_TOP_HZ: readonly number[] = [
  0, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0, 987.77, 1174.66,
];

function effectivePitchHz(entry: {
  readonly slot?: number;
  readonly playbackRate?: number;
}): number | null {
  if (entry.slot === undefined) return null;
  const base = SLOT_TOP_HZ[entry.slot] ?? 0;
  return Math.round(base * (entry.playbackRate ?? 1) * 10) / 10;
}

function ladderPort() {
  const { clock } = createHarnessClock();
  const heard: {
    readonly sound: string;
    readonly slot?: number;
    readonly playbackRate?: number;
  }[] = [];
  const port = createGameCuePort({
    clock,
    play: (sound, slot, playbackRate) =>
      heard.push({
        sound,
        ...(slot === undefined ? {} : { slot }),
        ...(playbackRate === undefined ? {} : { playbackRate }),
      }),
  });
  const play = (cue: GameCue) => {
    port.play(cue);
    clock.advance(GAME_CUE_COOLDOWN_MS);
  };
  const pitches = () => heard.map(effectivePitchHz);
  return { play, heard, pitches };
}

test('every climbing cue sounds the success ladder, one note per rung', () => {
  for (const cue of CLIMBS)
    expect({ cue, sound: sounds.eventIdFor(`game.${cue}`) }).toEqual({
      cue,
      sound: 'motif.success.step',
    });
  expect(sounds.get('motif.success.step').variants).toHaveLength(8);
});

test('each success in a row climbs strictly higher in pitch across every kind of success', () => {
  const { play, pitches } = ladderPort();
  for (const cue of CLIMBS) play(cue);
  const notes = pitches();
  expect(notes).toHaveLength(5);
  for (let i = 1; i < notes.length; i++) {
    expect(notes[i] ?? 0).toBeGreaterThan(notes[i - 1] ?? 0);
  }
});

test('large boards climb 16 distinct rising notes (D4 to D7) and cascade cleanly without repeating the top note', () => {
  const { play, heard, pitches } = ladderPort();
  for (let step = 0; step < 24; step++) play('pair-connected');
  const notes = pitches();
  expect(SUCCESS_LADDER_STEPS).toBe(16);
  expect(notes).toHaveLength(24);
  for (let i = 1; i < SUCCESS_LADDER_STEPS; i++) {
    expect(notes[i] ?? 0).toBeGreaterThan(notes[i - 1] ?? 0);
  }
  expect(notes[0]).toBeCloseTo(293.7, 0);
  expect(notes[10]).toBeCloseTo(1174.7, 0);
  expect(notes[15]).toBeCloseTo(2349.3, 0);
  for (let i = 1; i < notes.length; i++) {
    expect(notes[i]).not.toBe(notes[i - 1]);
  }
  for (const entry of heard) {
    expect(entry.slot).toBeGreaterThanOrEqual(1);
    expect(entry.slot).toBeLessThanOrEqual(8);
    expect(entry.playbackRate).toBeGreaterThanOrEqual(0.65);
    expect(entry.playbackRate).toBeLessThanOrEqual(2);
  }
});

test('a mistake steps back one note, keeping earlier progress', () => {
  const { play, pitches } = ladderPort();
  for (let step = 0; step < 4; step++) play('pair-connected');
  play('refused');
  play('pair-connected');
  play('path-cut');
  play('pair-connected');
  const notes = pitches();
  expect(notes[4]).toBeNull();
  expect(notes[5]).toBe(notes[2]);
  expect(notes[6]).toBeNull();
  expect(notes[7]).toBe(notes[1]);
});

test('a solve, a win or a new game starts the ladder again from the bottom', () => {
  for (const boundary of ['puzzle-solved', 'win', 'game-start'] as const) {
    const { play, pitches } = ladderPort();
    play('word-accepted');
    play('word-accepted');
    play(boundary);
    play('word-accepted');
    const notes = pitches();
    expect({ boundary, reset: notes[3] === notes[0], gap: notes[2] }).toEqual({
      boundary,
      reset: true,
      gap: null,
    });
  }
});

test('cues outside the ladder keep their own sound with no rung', () => {
  const { play, heard } = ladderPort();
  play('move');
  play('win');
  expect(heard).toEqual([
    { sound: 'tabletop.oak.move' },
    { sound: 'motif.victory' },
  ]);
});
