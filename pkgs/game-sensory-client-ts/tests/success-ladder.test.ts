import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  createGameCuePort,
  GAME_CUE_COOLDOWN_MS,
} from '@pkgs/game-sensory-client-ts/testing';
import { sounds } from '@pkgs/sounds-shared-ts/sounds.generated';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';

const CLIMBS: readonly GameCue[] = [
  'pair-connected',
  'word-accepted',
  'crate-home',
  'puzzle-correct',
  'combo',
];

function ladderPort() {
  const { clock } = createHarnessClock();
  const heard: { readonly sound: string; readonly slot?: number }[] = [];
  const port = createGameCuePort({
    clock,
    play: (sound, slot) =>
      heard.push(slot === undefined ? { sound } : { sound, slot }),
  });
  const play = (cue: GameCue) => {
    port.play(cue);
    clock.advance(GAME_CUE_COOLDOWN_MS);
  };
  const slots = () => heard.map((entry) => entry.slot ?? null);
  return { play, heard, slots };
}

test('every climbing cue sounds the success ladder, one note per rung', () => {
  for (const cue of CLIMBS)
    expect({ cue, sound: sounds.eventIdFor(`game.${cue}`) }).toEqual({
      cue,
      sound: 'motif.success.step',
    });
  expect(sounds.get('motif.success.step').variants).toHaveLength(8);
});

test('each success in a row climbs a step, across every kind of success', () => {
  const { play, slots } = ladderPort();
  for (const cue of CLIMBS) play(cue);
  expect(slots()).toEqual([1, 2, 3, 4, 5]);
});

test('the ladder holds on its top note', () => {
  const { play, slots } = ladderPort();
  for (let step = 0; step < 11; step++) play('pair-connected');
  expect(slots()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 8]);
});

test('a mistake steps back one note, keeping earlier progress', () => {
  const { play, slots } = ladderPort();
  for (let step = 0; step < 4; step++) play('pair-connected');
  play('refused');
  play('pair-connected');
  play('path-cut');
  play('pair-connected');
  expect(slots()).toEqual([1, 2, 3, 4, null, 3, null, 2]);
});

test('a solve, a win or a new game starts the ladder again from the bottom', () => {
  for (const boundary of ['puzzle-solved', 'win', 'game-start'] as const) {
    const { play, slots } = ladderPort();
    play('word-accepted');
    play('word-accepted');
    play(boundary);
    play('word-accepted');
    expect({ boundary, slots: slots() }).toEqual({
      boundary,
      slots: [1, 2, null, 1],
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
