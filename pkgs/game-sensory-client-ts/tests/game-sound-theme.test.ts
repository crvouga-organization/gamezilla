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
import { isSoundId } from '@pkgs/sounds-shared-ts/sounds.generated';
import {
  GAME_AMBIENCE_THEMES,
  GAME_CUES,
} from '@pkgs/turn-game-shared-ts/game-cue';

test('every game cue has a valid generated sound family or intentional null silence', () => {
  expect(Object.keys(GAME_CUE_SOUNDS).sort()).toEqual([...GAME_CUES].sort());
  for (const sound of Object.values(GAME_CUE_SOUNDS)) {
    if (sound !== null) expect(isSoundId(sound)).toBe(true);
  }
  expect(Object.keys(GAME_AMBIENCE_SOUNDS).sort()).toEqual(
    [...GAME_AMBIENCE_THEMES].sort()
  );
  for (const sound of Object.values(GAME_AMBIENCE_SOUNDS)) {
    if (sound !== null) expect(isSoundId(sound)).toBe(true);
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
  expect(heard).toEqual(['motif.victory', 'ui.switch.error']);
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
  expect(heard).toEqual(['tabletop.oak.move', 'tabletop.oak.capture']);
  advance(GAME_CUE_COOLDOWN_MS - 1);
  port.play('move');
  expect(heard).toHaveLength(2);
  advance(1);
  port.play('move');
  expect(heard).toEqual([
    'tabletop.oak.move',
    'tabletop.oak.capture',
    'tabletop.oak.move',
  ]);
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
  expect(heard).toEqual(['motif.victory']);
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
  expect(heard).toEqual(['tabletop.dice.drop', 'tabletop.oak.place']);
  port.play('puzzle-correct');
  port.play('move');
  port.play('win');
  port.play('your-turn');
  await Promise.resolve();
  expect(heard).toEqual([
    'tabletop.dice.drop',
    'tabletop.oak.place',
    'motif.victory',
  ]);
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
  expect(heard).toEqual([{ at: 0, sound: 'tabletop.metal.shot' }]);
  clock.advance(230);
  expect(heard).toEqual([
    { at: 0, sound: 'tabletop.metal.shot' },
    { at: 230, sound: 'tabletop.explosion.sunk' },
  ]);
  clock.advance(640);
  expect(heard).toEqual([
    { at: 0, sound: 'tabletop.metal.shot' },
    { at: 230, sound: 'tabletop.explosion.sunk' },
    { at: 870, sound: 'motif.victory' },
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
  expect(heard).toEqual([{ at: 400, sound: 'motif.checkmate' }]);
  clock.advance(540);
  expect(heard).toEqual([
    { at: 400, sound: 'motif.checkmate' },
    { at: 940, sound: 'motif.victory' },
  ]);
});

test('a new move arc cancels stale pending move beats without interleaving or cancelling protected endings', async () => {
  const { clock, timers } = createHarnessClock();
  const heard: { readonly at: number; readonly cue: string }[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: () => undefined,
    playCue: (cue) => heard.push({ at: clock.now(), cue }),
  });
  port.play('drop');
  port.play('land');
  await Promise.resolve();
  expect(heard).toEqual([{ at: 0, cue: 'drop' }]);
  clock.advance(80);
  port.play('drop');
  port.play('land');
  port.play('your-turn');
  await Promise.resolve();
  clock.advance(150);
  clock.advance(180);
  expect(heard).toEqual([
    { at: 0, cue: 'drop' },
    { at: 80, cue: 'drop' },
    { at: 230, cue: 'land' },
    { at: 410, cue: 'your-turn' },
  ]);
  port.play('checkmate');
  port.play('lose');
  await Promise.resolve();
  clock.advance(50);
  port.play('rating-loss');
  await Promise.resolve();
  clock.advance(350);
  clock.advance(540);
  expect(heard.slice(4)).toEqual([
    { at: 460, cue: 'rating-loss' },
    { at: 810, cue: 'checkmate' },
    { at: 1350, cue: 'lose' },
  ]);
});

test('the winning disc drops and lands before the victory sound', async () => {
  const { clock, timers } = createHarnessClock();
  const heard: string[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: () => undefined,
    playCue: (cue) => heard.push(cue),
  });
  port.play('win');
  port.play('drop');
  port.play('land');
  await Promise.resolve();
  expect(heard).toEqual(['drop']);
  clock.advance(150);
  expect(heard).toEqual(['drop', 'land']);
  clock.advance(330);
  expect(heard).toEqual(['drop', 'land', 'win']);
});

test('forwards playbackRate options through the arbitrated cue port', async () => {
  const { clock, timers } = createHarnessClock();
  const rates: (number | undefined)[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: () => undefined,
    playCue: (_cue, _slot, options) => rates.push(options?.playbackRate),
  });
  port.play('bounce-paddle', { playbackRate: 1.3 });
  await Promise.resolve();
  expect(rates).toEqual([1.3]);
});

test('orders final impact hits and trick-taken before win cues', async () => {
  const { clock, timers } = createHarnessClock();
  const heard: { readonly at: number; readonly cue: string }[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: () => undefined,
    playCue: (cue) => heard.push({ at: clock.now(), cue }),
  });
  port.play('hit');
  port.play('win');
  await Promise.resolve();
  expect(heard).toEqual([{ at: 0, cue: 'hit' }]);
  clock.advance(420);
  expect(heard).toEqual([
    { at: 0, cue: 'hit' },
    { at: 420, cue: 'win' },
  ]);

  const { clock: clock2, timers: timers2 } = createHarnessClock();
  const trickHeard: { readonly at: number; readonly cue: string }[] = [];
  const port2 = createArbitratedGameCuePort({
    clock: clock2,
    timers: timers2,
    play: () => undefined,
    playCue: (cue) => trickHeard.push({ at: clock2.now(), cue }),
  });
  port2.play('card-play');
  port2.play('trick-taken');
  port2.play('win');
  await Promise.resolve();
  clock2.advance(500);
  expect(trickHeard.map((entry) => entry.cue)).toEqual([
    'card-play',
    'trick-taken',
    'win',
  ]);
});
