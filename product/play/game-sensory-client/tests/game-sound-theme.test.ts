import { expect, spyOn, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createGatedHaptics,
  createRecordingHaptics,
} from '@platform/device-shared/haptics';
import { isSoundId } from '@platform/sounds-shared/sounds.generated';
import {
  GAME_AMBIENCE_THEMES,
  GAME_CUES,
} from '@platform/turn-game-shared/game-cue';
import {
  createArbitratedGameCuePort,
  createGameCuePort,
  GAME_AMBIENCE_SOUNDS,
  GAME_CUE_COOLDOWN_MS,
  GAME_CUE_HAPTICS,
  GAME_CUE_SOUNDS,
} from '@product/game-sensory-client/testing';
import { createEffect, createRoot, createSignal, flush } from 'solid-js';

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
  port.play('searching');
  port.play('search-stopped');
  expect(heard).toEqual([
    'motif.victory',
    'ui.switch.error',
    'motif.presence.in',
    'motif.presence.out',
  ]);
  expect(Object.keys(GAME_CUE_HAPTICS)).toHaveLength(GAME_CUES.length);
  expect(haptics.calls).toEqual([
    GAME_CUE_HAPTICS.win,
    GAME_CUE_HAPTICS.refused,
    GAME_CUE_HAPTICS.searching,
    GAME_CUE_HAPTICS['search-stopped'],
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

test('feel is immediate and a matching game sound does not vibrate twice', async () => {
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
  await Promise.resolve();
  expect(heard).toEqual([GAME_CUE_SOUNDS.move ?? '']);
  expect(haptics.calls).toEqual([
    GAME_CUE_HAPTICS.check,
    GAME_CUE_HAPTICS.check,
    GAME_CUE_HAPTICS.move,
  ]);
  clock.advance(GAME_CUE_COOLDOWN_MS);
  port.play('move');
  await Promise.resolve();
  port.feel?.('move');
  expect(heard).toHaveLength(2);
  expect(haptics.calls).toHaveLength(4);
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

test('a rating loss reported with defeat sounds once after the result', async () => {
  const { clock, timers } = createHarnessClock();
  const heard: string[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: () => undefined,
    playCue: (cue) => heard.push(cue),
  });
  port.play('rating-loss');
  port.play('checkmate');
  port.play('lose');
  port.play('rating-loss');
  await Promise.resolve();
  clock.advance(940);
  expect(heard).toEqual(['checkmate', 'lose']);
  clock.advance(2_000);
  expect(heard).toEqual(['checkmate', 'lose', 'rating-loss']);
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
  port.play('rating-loss');
  await Promise.resolve();
  expect(heard).toHaveLength(4);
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

function expectTrackedEvents(run: () => void) {
  const warn = spyOn(console, 'warn');
  const error = spyOn(console, 'error');
  try {
    run();
    const logs = [...warn.mock.calls, ...error.mock.calls].flat().map(String);
    expect(
      logs.filter((line) => line.includes('STRICT_READ_UNTRACKED'))
    ).toEqual([]);
  } finally {
    warn.mockRestore();
    error.mockRestore();
  }
}

test('game feedback samples the current preferences once for each event', () => {
  const { clock } = createHarnessClock();
  const [event, emit] = createSignal(0);
  const [reduced, setReduced] = createSignal(true);
  const [muted, setMuted] = createSignal(false);
  const [theme, setTheme] = createSignal<'light' | 'dark'>('light');
  const haptics = createRecordingHaptics();
  const heard: string[] = [];
  const port = createGameCuePort({
    clock,
    theme,
    haptics: createGatedHaptics(
      () => haptics,
      () => !reduced()
    ),
    play: (sound) => {
      if (!muted()) heard.push(sound);
    },
  });
  const playFeedback = () => {
    port.play('move');
    port.feel?.('check');
  };
  expectTrackedEvents(() => {
    const dispose = createRoot((dispose) => {
      createEffect(event, playFeedback);
      return dispose;
    });
    try {
      flush();
      expect(heard).toEqual(['tabletop.resin.tile']);
      expect(haptics.calls).toEqual([]);
      clock.advance(GAME_CUE_COOLDOWN_MS);
      setTheme('dark');
      setReduced(false);
      setMuted(true);
      flush();
      expect(haptics.calls).toEqual([]);
      emit(1);
      flush();
      expect(heard).toHaveLength(1);
      expect(haptics.calls).toEqual(['light', 'heavy']);
      clock.advance(GAME_CUE_COOLDOWN_MS);
      setMuted(false);
      flush();
      expect(heard).toHaveLength(1);
      emit(2);
      flush();
      expect(heard).toEqual(['tabletop.resin.tile', 'tabletop.oak.move']);
    } finally {
      dispose();
    }
  });
});

test('ambience follows the active board and releases each track on exit or disposal', () => {
  const { clock } = createHarnessClock();
  const [active, setActive] = createSignal(false);
  const [theme, setTheme] = createSignal<'light' | 'dark'>('light');
  const [volume, setVolume] = createSignal(1);
  const events: string[] = [];
  const port = createArbitratedGameCuePort({
    clock,
    theme,
    play: () => undefined,
    startMusic: (sound) => {
      events.push('start ' + sound + ' ' + String(volume()));
      return () => events.push('stop ' + sound + ' ' + String(volume()));
    },
  });
  const boardAmbience = (enabled: boolean) =>
    enabled ? port.ambience?.('battleship-ocean') : undefined;
  expectTrackedEvents(() => {
    const dispose = createRoot((dispose) => {
      createEffect(active, boardAmbience);
      return dispose;
    });
    try {
      flush();
      expect(events).toEqual([]);
      setActive(true);
      flush();
      setVolume(0);
      setTheme('dark');
      flush();
      expect(events).toEqual(['start ambience.ocean 1']);
      setActive(false);
      flush();
      setActive(true);
      flush();
    } finally {
      dispose();
    }
    expect(events).toEqual([
      'start ambience.ocean 1',
      'stop ambience.ocean 0',
      'start ambience.ocean 0',
      'stop ambience.ocean 0',
    ]);
  });
});
