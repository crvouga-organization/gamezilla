import { describe, expect, test } from 'bun:test';
import { assertProperty } from '@pkgs/property-shared-ts/assert-property';
import fc from 'fast-check';
import {
  createFeedbackState,
  decideFeedback,
  type FeedbackContext,
  type FeedbackOrigin,
  MAX_ACTION_DEDUP_WINDOW,
  MAX_GLOBAL_VOICES,
} from '../src/feedback-decision';
import { createSoundEngine } from '../src/sound-engine';
import { type FeedbackEventId, sounds } from '../src/sounds.generated';

function baseContext(
  overrides: Partial<FeedbackContext> = {}
): FeedbackContext {
  return {
    theme: 'dark',
    masterMuted: false,
    masterVolume: 1,
    busMuted: { interface: false, effects: false, ambience: false },
    busVolume: { interface: 1, effects: 1, ambience: 1 },
    speechActive: false,
    foreground: true,
    reducedMotion: false,
    respectReducedMotion: true,
    canPlayCues: true,
    ...overrides,
  };
}

type ContactStep = {
  readonly event: FeedbackEventId;
  readonly deltaMs: number;
  readonly actionId: string | undefined;
  readonly intensity: number;
};

function checkMultiTakeRun(seed: number, steps: readonly ContactStep[]): void {
  let state = createFeedbackState(seed);
  let now = 1000;
  const lastSlotBySound = new Map<string, number>();
  for (const step of steps) {
    now += step.deltaMs;
    const decision = decideFeedback(
      state,
      {
        event: step.event,
        atMs: now,
        actionId: step.actionId,
        intensity: step.intensity,
      },
      baseContext()
    );
    state = decision.nextState;
    expect(state.seenActionIds.length).toBeLessThanOrEqual(
      MAX_ACTION_DEDUP_WINDOW
    );
    expect(state.activeVoices.length).toBeLessThanOrEqual(MAX_GLOBAL_VOICES);
    const cmd = decision.commands[0];
    if (cmd === undefined || sounds.get(cmd.soundId).variants.length <= 1) {
      continue;
    }
    const prev = lastSlotBySound.get(cmd.soundId);
    if (prev !== undefined) expect(cmd.variantSlot).not.toBe(prev);
    lastSlotBySound.set(cmd.soundId, cmd.variantSlot);
  }
}

function checkOfflineEchoRun(
  idA: string,
  rawIdB: string,
  echoCount: number
): void {
  const idB = idA === rawIdB ? `${rawIdB}-next` : rawIdB;
  let state = createFeedbackState(7);
  let now = 1000;
  const ctx = baseContext();

  const local = decideFeedback(
    state,
    { event: 'game.capture', atMs: now, origin: 'local', actionId: idA },
    ctx
  );
  expect(local.outcome).toBe('play');
  state = local.nextState;

  for (let i = 0; i < echoCount; i += 1) {
    now += 300;
    const echo = decideFeedback(
      state,
      { event: 'game.capture', atMs: now, origin: 'remote', actionId: idA },
      ctx
    );
    expect(echo.outcome).toBe('skip');
    expect(echo.reason).toBe('deduped-action');
    state = echo.nextState;
  }

  now += 300;
  const next = decideFeedback(
    state,
    { event: 'game.move', atMs: now, origin: 'local', actionId: idB },
    ctx
  );
  expect(next.outcome).toBe('play');
}

function checkSuppressedGates(): void {
  const suppressedOrigins: readonly FeedbackOrigin[] = [
    'echo',
    'hydrate',
    'reconnect',
    'rollback',
    'seek',
  ];
  for (const origin of suppressedOrigins) {
    const res = decideFeedback(
      createFeedbackState(1),
      { event: 'game.capture', atMs: 1000, origin },
      baseContext()
    );
    expect(res.commands).toEqual([]);
    expect(res.reason).toBe('suppressed-origin');
  }
  const muted = decideFeedback(
    createFeedbackState(1),
    { event: 'game.move', atMs: 1000 },
    baseContext({ masterMuted: true })
  );
  expect(muted.reason).toBe('master-muted');
  const bg = decideFeedback(
    createFeedbackState(1),
    { event: 'game.move', atMs: 1000 },
    baseContext({ foreground: false })
  );
  expect(bg.reason).toBe('background');
  const unconfirmed = decideFeedback(
    createFeedbackState(1),
    { event: 'game.win', atMs: 1000, confirmed: false },
    baseContext()
  );
  expect(unconfirmed.reason).toBe('unconfirmed-reward');
}

function createFailingPort() {
  return {
    createPlayer: () => ({
      volume: 1,
      play: () => {
        throw new Error('simulated device failure');
      },
      pause: () => undefined,
      seekTo: () => Promise.reject(new Error('seek failed')),
      replace: () => undefined,
      remove: () => undefined,
    }),
    getStatus: () => ({
      playing: false,
      isLoaded: false,
      duration: 0,
      currentTime: 0,
      didJustFinish: false,
    }),
    subscribeStatus: () => () => undefined,
  };
}

function runSimulatedGame(mode: 'on' | 'muted' | 'failing'): readonly number[] {
  let gameRng = 0x12345678;
  const nextGameRoll = (): number => {
    gameRng = (Math.imul(gameRng, 1664525) + 1013904223) >>> 0;
    return gameRng % 6;
  };
  const engine = createSoundEngine({
    audio: createFailingPort(),
    muted: () => mode === 'muted',
    seed: mode === 'on' ? 11 : mode === 'muted' ? 22 : 33,
  });
  const trace: number[] = [];
  for (let turn = 0; turn < 30; turn += 1) {
    const roll = nextGameRoll();
    trace.push(roll);
    engine.playEvent(roll === 5 ? 'game.capture' : 'game.move', {
      actionId: `turn-${String(turn)}`,
    });
  }
  engine.dispose();
  return trace;
}

const MULTI_TAKE_EVENTS: readonly FeedbackEventId[] = [
  'game.move',
  'game.capture',
  'game.card-play',
  'game.hit',
  'ui.press',
];

describe('feedback decision property invariants', () => {
  test('never repeats variants back-to-back on multi-take contacts and bounds state', () => {
    assertProperty(
      'multi-take non-repeat and bounded state',
      fc.property(
        fc.integer({ min: 1, max: 100_000 }),
        fc.array(
          fc.record({
            event: fc.constantFrom(...MULTI_TAKE_EVENTS),
            deltaMs: fc.integer({ min: 50, max: 800 }),
            actionId: fc.option(fc.string({ minLength: 1, maxLength: 12 }), {
              nil: undefined,
            }),
            intensity: fc.double({ min: 0, max: 1, noNaN: true }),
          }),
          { minLength: 10, maxLength: 120 }
        ),
        checkMultiTakeRun
      ),
      { numRuns: 40 }
    );
  });

  test('offline optimistic move plays once and duplicate reconnect echoes stay silent', () => {
    assertProperty(
      'offline move dedup across reconnect echoes',
      fc.property(
        fc.string({ minLength: 2, maxLength: 16 }),
        fc.string({ minLength: 2, maxLength: 16 }),
        fc.integer({ min: 1, max: 5 }),
        checkOfflineEchoRun
      ),
      { numRuns: 50 }
    );
  });
});

describe('feedback decision gates and determinism', () => {
  test('suppressed origins, mute, background, and unconfirmed rewards emit zero commands', () => {
    checkSuppressedGates();
  });

  test('Companion speech ducks competing effects and restores volume afterward', () => {
    const base = createFeedbackState(9);
    const normal = decideFeedback(
      base,
      { event: 'game.move', atMs: 1000 },
      baseContext({ speechActive: false })
    );
    const ducked = decideFeedback(
      base,
      { event: 'game.move', atMs: 1000 },
      baseContext({ speechActive: true })
    );
    expect(normal.commands[0]?.ducked).toBe(false);
    expect(ducked.commands[0]?.ducked).toBe(true);
    expect(ducked.commands[0]?.volume ?? 1).toBeLessThan(
      (normal.commands[0]?.volume ?? 0) * 0.5
    );
  });

  test('gameplay trace and RNG stay byte-identical with audio on, muted, and failing', () => {
    const traceOn = runSimulatedGame('on');
    expect(traceOn).toEqual(runSimulatedGame('muted'));
    expect(traceOn).toEqual(runSimulatedGame('failing'));
  });

  test('clamps playbackRate to safe bounds and falls back to 1 when non-finite', () => {
    const base = createFeedbackState(11);
    const low = decideFeedback(
      base,
      { event: 'game.bounce-paddle', atMs: 1000, playbackRate: 0.2 },
      baseContext()
    );
    const high = decideFeedback(
      base,
      { event: 'game.bounce-paddle', atMs: 1000, playbackRate: 2.5 },
      baseContext()
    );
    const mid = decideFeedback(
      base,
      { event: 'game.bounce-paddle', atMs: 1000, playbackRate: 1.2 },
      baseContext()
    );
    const invalid = decideFeedback(
      base,
      { event: 'game.bounce-paddle', atMs: 1000, playbackRate: Number.NaN },
      baseContext()
    );
    expect(low.commands[0]?.playbackRate).toBe(0.75);
    expect(high.commands[0]?.playbackRate).toBe(1.45);
    expect(mid.commands[0]?.playbackRate).toBe(1.2);
    expect(invalid.commands[0]?.playbackRate).toBe(1);
  });
});
