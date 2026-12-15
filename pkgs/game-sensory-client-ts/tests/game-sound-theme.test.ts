import { expect, test } from 'bun:test';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createRecordingHaptics } from '@pkgs/device-shared-ts/haptics';
import {
  createArbitratedGameCuePort,
  createGameCuePort,
  GAME_AMBIENCE_SOUNDS,
  GAME_CUE_COOLDOWN_MS,
  GAME_CUE_HAPTICS,
  GAME_CUE_SOUNDS,
} from '@pkgs/game-sensory-client-ts/testing';
import { isSoundId } from '@pkgs/sounds-shared-ts/sound-id';
import {
  GAME_AMBIENCE_THEMES,
  GAME_CUES,
} from '@pkgs/turn-game-shared-ts/game-cue';

test('every game cue has a sound and every sound is one the app has', () => {
  expect(Object.keys(GAME_CUE_SOUNDS).sort()).toEqual([...GAME_CUES].sort());
  for (const sound of Object.values(GAME_CUE_SOUNDS)) {
    expect(isSoundId(sound)).toBe(true);
  }
  expect(Object.keys(GAME_AMBIENCE_SOUNDS).sort()).toEqual(
    [...GAME_AMBIENCE_THEMES].sort()
  );
  for (const sound of Object.values(GAME_AMBIENCE_SOUNDS)) {
    expect(isSoundId(sound)).toBe(true);
  }
});

function playedThrough() {
  const { clock } = createHarnessClock();
  const heard: string[] = [];
  const haptics = createRecordingHaptics();
  const port = createGameCuePort({
    clock,
    play: (sound) => heard.push(sound),
    haptics,
  });
  return { port, heard, haptics, advance: clock.advance };
}

test('a cue sounds the sound its theme names and triggers optional haptics', () => {
  const { port, heard, haptics } = playedThrough();
  port.play('win');
  port.play('refused');
  expect(heard).toEqual(['gameplay.victory', 'gameplay.invalidMove']);
  expect(Object.keys(GAME_CUE_HAPTICS)).toHaveLength(GAME_CUES.length);
  expect(haptics.calls).toEqual([
    GAME_CUE_HAPTICS.win,
    GAME_CUE_HAPTICS.refused,
  ]);
});

test('the same cue within the cooldown sounds once, a different cue still sounds', () => {
  const { port, heard, advance } = playedThrough();
  port.play('move');
  port.play('move');
  port.play('capture');
  expect(heard).toEqual(['gameplay.move', 'gameplay.capture']);
  advance(GAME_CUE_COOLDOWN_MS - 1);
  port.play('move');
  expect(heard).toHaveLength(2);
  advance(1);
  port.play('move');
  expect(heard).toEqual(['gameplay.move', 'gameplay.capture', 'gameplay.move']);
});

test('microtask layer arbitration keeps only the highest-priority cue in the same tick', async () => {
  const { clock } = createHarnessClock();
  const heard: string[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    play: (sound) => heard.push(sound),
  });
  port.play('move');
  port.play('win');
  port.play('capture');
  await Promise.resolve();
  expect(heard).toEqual(['gameplay.victory']);
});

// regression: arbitration-drops-a-move-own-cues
test('cues of the same layer in one tick all sound, in order, while a higher layer still wins', async () => {
  const { clock } = createHarnessClock();
  const heard: string[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    play: (sound) => heard.push(sound),
  });
  port.play('drop');
  port.play('land');
  port.play('drop');
  await Promise.resolve();
  expect(heard).toEqual(['gameplay.drop', 'gameplay.land']);
  port.play('puzzle-correct');
  port.play('move');
  port.play('win');
  port.play('your-turn');
  await Promise.resolve();
  expect(heard).toEqual(['gameplay.drop', 'gameplay.land', 'gameplay.victory']);
});

test('every game cue has a haptic mapping', () => {
  expect(Object.keys(GAME_CUE_HAPTICS).sort()).toEqual([...GAME_CUES].sort());
});

test('feel emits immediate haptics without sound and respects cooldown independently', () => {
  const { clock } = createHarnessClock();
  const heard: string[] = [];
  const haptics = createRecordingHaptics();
  const port = createArbitratedGameCuePort({
    clock,
    play: (sound) => heard.push(sound),
    haptics,
  });
  port.feel?.('check');
  port.feel?.('check');
  expect(heard).toEqual([]);
  expect(haptics.calls).toEqual([GAME_CUE_HAPTICS.check]);
  clock.advance(GAME_CUE_COOLDOWN_MS);
  port.feel?.('check');
  expect(haptics.calls).toEqual([
    GAME_CUE_HAPTICS.check,
    GAME_CUE_HAPTICS.check,
  ]);
  port.play('move');
  port.feel?.('move');
  expect(haptics.calls).toEqual([
    GAME_CUE_HAPTICS.check,
    GAME_CUE_HAPTICS.check,
    GAME_CUE_HAPTICS.move,
  ]);
});

test('choreographed multi-beat sequences preserve dramatic events and space beats over timers', async () => {
  const { clock, timers } = createHarnessClock();
  const heard: { readonly at: number; readonly sound: string }[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: (sound) => heard.push({ at: clock.now(), sound }),
  });
  port.play('shot-fired');
  port.play('sunk');
  port.play('win');
  await Promise.resolve();
  expect(heard).toEqual([{ at: 0, sound: 'gameplay.shotFired' }]);
  clock.advance(230);
  expect(heard).toEqual([
    { at: 0, sound: 'gameplay.shotFired' },
    { at: 230, sound: 'gameplay.sunk' },
  ]);
  clock.advance(640);
  expect(heard).toEqual([
    { at: 0, sound: 'gameplay.shotFired' },
    { at: 230, sound: 'gameplay.sunk' },
    { at: 870, sound: 'gameplay.victory' },
  ]);
});

test('checkmate leads smoothly into victory after the board move and check', async () => {
  const { clock, timers } = createHarnessClock();
  const heard: { readonly at: number; readonly sound: string }[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: (sound) => heard.push({ at: clock.now(), sound }),
  });
  port.play('checkmate');
  port.play('win');
  await Promise.resolve();
  expect(heard).toEqual([]);
  clock.advance(400);
  expect(heard).toEqual([{ at: 400, sound: 'chess.checkmate' }]);
  clock.advance(540);
  expect(heard).toEqual([
    { at: 400, sound: 'chess.checkmate' },
    { at: 940, sound: 'gameplay.victory' },
  ]);
});
