import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { useOptionalHaptics } from '@pkgs/device-client-ts/solid';
import {
  createGatedHaptics,
  type HapticKind,
  type HapticsPort,
} from '@pkgs/device-shared-ts/haptics';
import { useOptionalSoundEngine } from '@pkgs/sounds-client-ts/solid';
import { semanticWeightFor } from '@pkgs/sounds-shared-ts/semantic-sound';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import { type SoundId, sounds } from '@pkgs/sounds-shared-ts/sounds.generated';
import {
  type GameCuePort,
  GameCuePortProvider,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  GameAmbienceTheme,
  GameCue,
} from '@pkgs/turn-game-shared-ts/game-cue';
import {
  useOptionalColorScheme,
  useOptionalReducedMotion,
} from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import { onCleanup, untrack } from 'solid-js';
import { endingGap, withFinalImpact } from './ending-cues';
import { createSuccessLadder } from './success-ladder';

export function gameCueSoundFor(
  cue: GameCue,
  theme?: SoundThemeId
): SoundId | null {
  return sounds.eventIdFor(`game.${cue}`, theme);
}

export function gameAmbienceSoundFor(
  ambience: GameAmbienceTheme,
  theme?: SoundThemeId
): SoundId | null {
  return sounds.eventIdFor(`ambience.${ambience}`, theme);
}

export const GAME_CUE_SOUNDS: Readonly<Record<GameCue, SoundId | null>> = {
  searching: sounds.eventIdFor('game.searching'),
  'search-stopped': sounds.eventIdFor('game.search-stopped'),
  'match-found': sounds.eventIdFor('game.match-found'),
  'game-start': sounds.eventIdFor('game.game-start'),
  'your-turn': sounds.eventIdFor('game.your-turn'),
  'opponent-joined': sounds.eventIdFor('game.opponent-joined'),
  'opponent-left': sounds.eventIdFor('game.opponent-left'),
  'countdown-tick': sounds.eventIdFor('game.countdown-tick'),
  'countdown-final': sounds.eventIdFor('game.countdown-final'),
  'clock-tick': sounds.eventIdFor('game.clock-tick'),
  'low-on-time': sounds.eventIdFor('game.low-on-time'),
  'time-expired': sounds.eventIdFor('game.time-expired'),
  win: sounds.eventIdFor('game.win'),
  lose: sounds.eventIdFor('game.lose'),
  draw: sounds.eventIdFor('game.draw'),
  resign: sounds.eventIdFor('game.resign'),
  'game-end': sounds.eventIdFor('game.game-end'),
  'draw-offer': sounds.eventIdFor('game.draw-offer'),
  rematch: sounds.eventIdFor('game.rematch'),
  'spectator-joined': sounds.eventIdFor('game.spectator-joined'),
  refused: sounds.eventIdFor('game.refused'),
  select: sounds.eventIdFor('game.select'),
  deselect: sounds.eventIdFor('game.deselect'),
  move: sounds.eventIdFor('game.move'),
  capture: sounds.eventIdFor('game.capture'),
  check: sounds.eventIdFor('game.check'),
  checkmate: sounds.eventIdFor('game.checkmate'),
  stalemate: sounds.eventIdFor('game.stalemate'),
  castle: sounds.eventIdFor('game.castle'),
  promote: sounds.eventIdFor('game.promote'),
  place: sounds.eventIdFor('game.place'),
  push: sounds.eventIdFor('game.push'),
  drop: sounds.eventIdFor('game.drop'),
  land: sounds.eventIdFor('game.land'),
  'shot-fired': sounds.eventIdFor('game.shot-fired'),
  hit: sounds.eventIdFor('game.hit'),
  miss: sounds.eventIdFor('game.miss'),
  sunk: sounds.eventIdFor('game.sunk'),
  'sonar-ping': sounds.eventIdFor('game.sonar-ping'),
  'ship-place': sounds.eventIdFor('game.ship-place'),
  'ship-rotate': sounds.eventIdFor('game.ship-rotate'),
  'fleet-ready': sounds.eventIdFor('game.fleet-ready'),
  'card-deal': sounds.eventIdFor('game.card-deal'),
  'card-pass': sounds.eventIdFor('game.card-pass'),
  'card-play': sounds.eventIdFor('game.card-play'),
  'trick-taken': sounds.eventIdFor('game.trick-taken'),
  'hearts-broken': sounds.eventIdFor('game.hearts-broken'),
  'queen-of-spades': sounds.eventIdFor('game.queen-of-spades'),
  'shoot-the-moon': sounds.eventIdFor('game.shoot-the-moon'),
  'wall-placed': sounds.eventIdFor('game.wall-placed'),
  'pawn-jump': sounds.eventIdFor('game.pawn-jump'),
  'path-extend': sounds.eventIdFor('game.path-extend'),
  'pair-connected': sounds.eventIdFor('game.pair-connected'),
  'path-cut': sounds.eventIdFor('game.path-cut'),
  'tile-place': sounds.eventIdFor('game.tile-place'),
  'tile-remove': sounds.eventIdFor('game.tile-remove'),
  'word-accepted': sounds.eventIdFor('game.word-accepted'),
  'word-rejected': sounds.eventIdFor('game.word-rejected'),
  'crate-home': sounds.eventIdFor('game.crate-home'),
  serve: sounds.eventIdFor('game.serve'),
  'bounce-paddle': sounds.eventIdFor('game.bounce-paddle'),
  'bounce-wall': sounds.eventIdFor('game.bounce-wall'),
  steer: sounds.eventIdFor('game.steer'),
  crash: sounds.eventIdFor('game.crash'),
  point: sounds.eventIdFor('game.point'),
  danger: sounds.eventIdFor('game.danger'),
  combo: sounds.eventIdFor('game.combo'),
  'puzzle-correct': sounds.eventIdFor('game.puzzle-correct'),
  'puzzle-wrong': sounds.eventIdFor('game.puzzle-wrong'),
  'puzzle-solved': sounds.eventIdFor('game.puzzle-solved'),
  'pack-completed': sounds.eventIdFor('game.pack-completed'),
  'puzzle-hint': sounds.eventIdFor('game.puzzle-hint'),
  'rating-gain': sounds.eventIdFor('game.rating-gain'),
  'rating-loss': sounds.eventIdFor('game.rating-loss'),
};

export const GAME_CUE_HAPTICS: Readonly<Record<GameCue, HapticKind>> = {
  searching: 'selection',
  'search-stopped': 'selection',
  'match-found': 'success',
  'game-start': 'medium',
  'your-turn': 'light',
  'opponent-joined': 'selection',
  'opponent-left': 'selection',
  'spectator-joined': 'selection',
  'countdown-tick': 'selection',
  'countdown-final': 'warning',
  'clock-tick': 'selection',
  'low-on-time': 'warning',
  'time-expired': 'error',
  win: 'success',
  lose: 'error',
  draw: 'medium',
  resign: 'warning',
  'game-end': 'medium',
  'draw-offer': 'warning',
  rematch: 'light',
  refused: 'error',
  select: 'selection',
  deselect: 'selection',
  move: 'light',
  capture: 'medium',
  check: 'heavy',
  checkmate: 'heavy',
  stalemate: 'medium',
  castle: 'medium',
  promote: 'heavy',
  place: 'medium',
  push: 'medium',
  drop: 'light',
  land: 'medium',
  'shot-fired': 'medium',
  hit: 'medium',
  miss: 'light',
  sunk: 'heavy',
  'sonar-ping': 'selection',
  'ship-place': 'medium',
  'ship-rotate': 'selection',
  'fleet-ready': 'success',
  'card-deal': 'selection',
  'card-pass': 'light',
  'card-play': 'light',
  'trick-taken': 'medium',
  'hearts-broken': 'heavy',
  'queen-of-spades': 'heavy',
  'shoot-the-moon': 'success',
  'wall-placed': 'medium',
  'pawn-jump': 'medium',
  'path-extend': 'selection',
  'pair-connected': 'heavy',
  'path-cut': 'medium',
  'tile-place': 'light',
  'tile-remove': 'selection',
  'word-accepted': 'success',
  'word-rejected': 'error',
  'crate-home': 'heavy',
  serve: 'medium',
  'bounce-paddle': 'medium',
  'bounce-wall': 'light',
  steer: 'light',
  crash: 'heavy',
  point: 'heavy',
  danger: 'warning',
  combo: 'heavy',
  'puzzle-correct': 'medium',
  'puzzle-wrong': 'error',
  'puzzle-solved': 'success',
  'pack-completed': 'success',
  'puzzle-hint': 'light',
  'rating-gain': 'light',
  'rating-loss': 'warning',
};

export const GAME_AMBIENCE_SOUNDS: Readonly<
  Record<GameAmbienceTheme, SoundId | null>
> = {
  'battleship-ocean': sounds.eventIdFor('ambience.battleship-ocean'),
};

export const GAME_CUE_COOLDOWN_MS = 40;

const MAX_TRACKED_GAME_CUES = 128;

const LAUNCH_PRELUDE_CUES: ReadonlySet<GameCue> = new Set<GameCue>([
  'shot-fired',
  'card-play',
  'drop',
  'place',
]);

const DRAMATIC_MILESTONE_CUES: ReadonlySet<GameCue> = new Set<GameCue>([
  'sunk',
  'checkmate',
  'stalemate',
  'hearts-broken',
  'queen-of-spades',
  'shoot-the-moon',
  'crate-home',
  'pair-connected',
  'word-accepted',
]);

const LAUNCH_CONSEQUENCE_CUES: ReadonlySet<GameCue> = new Set<GameCue>([
  ...DRAMATIC_MILESTONE_CUES,
  'hit',
  'trick-taken',
]);

const BOARD_ENDING_LEAD_DELAY_MS = 400;

const DEFAULT_SEQUENCE_GAP_MS = 180;

const SEQUENCE_GAP_AFTER: Readonly<Partial<Record<GameCue, number>>> = {
  drop: 150,
  'shot-fired': 230,
  'card-play': 160,
  place: 130,
  'crate-home': 240,
  'pair-connected': 240,
  'word-accepted': 240,
  'hearts-broken': 380,
  'queen-of-spades': 380,
  checkmate: 540,
  stalemate: 460,
  sunk: 640,
};

function cueWeight(cue: GameCue, theme?: SoundThemeId): number {
  return sounds.forEvent(`game.${cue}`, theme) === null
    ? 0
    : semanticWeightFor(`game.${cue}`);
}

function sequenceLeadDelayMs(first: GameCue): number {
  return first === 'checkmate' || first === 'stalemate'
    ? BOARD_ENDING_LEAD_DELAY_MS
    : 0;
}

function sequenceGapAfter(cue: GameCue, next: GameCue | undefined): number {
  return (
    endingGap(cue, next) ?? SEQUENCE_GAP_AFTER[cue] ?? DEFAULT_SEQUENCE_GAP_MS
  );
}

function selectCueArc(
  cues: readonly GameCue[],
  timers: Timers | undefined,
  theme?: SoundThemeId
): readonly GameCue[] {
  if (cues.length <= 1) return cues;
  const maxWeight = Math.max(...cues.map((cue) => cueWeight(cue, theme)));
  const top: GameCue[] = [];
  const dramatic: GameCue[] = [];
  const launch: GameCue[] = [];
  const seen = new Set<GameCue>();
  for (const cue of cues) {
    if (seen.has(cue)) continue;
    seen.add(cue);
    if (cueWeight(cue, theme) === maxWeight) {
      top.push(cue);
    } else if (DRAMATIC_MILESTONE_CUES.has(cue)) {
      dramatic.push(cue);
    } else if (LAUNCH_PRELUDE_CUES.has(cue)) {
      launch.push(cue);
    }
  }
  const beats = withFinalImpact(seen, top, dramatic, timers);
  const keepLaunch =
    launch.length > 0 &&
    (beats.length > 0 || top.some((cue) => LAUNCH_CONSEQUENCE_CUES.has(cue)));
  return [
    ...(keepLaunch ? launch : []),
    ...beats,
    ...top,
    ...resultRatings(top, seen, timers),
  ];
}

function resultRatings(
  top: readonly GameCue[],
  seen: ReadonlySet<GameCue>,
  timers: Timers | undefined
): GameCue[] {
  if (
    !timers ||
    !top.some((cue) => cue === 'win' || cue === 'lose' || cue === 'draw')
  )
    return [];
  return [...seen].filter(
    (cue) =>
      (cue === 'rating-loss' || cue === 'rating-gain') && !top.includes(cue)
  );
}

export function createGameCuePort(args: {
  readonly clock: Clock;
  readonly play: (sound: SoundId, variantSlot?: number) => void;
  readonly playCue?: (cue: GameCue, variantSlot?: number) => void;
  readonly haptics?: HapticsPort | undefined;
  readonly startMusic?: (sound: SoundId) => () => void;
  readonly theme?: () => SoundThemeId | undefined;
}): GameCuePort {
  const ladder = createSuccessLadder();
  const lastPlayed = new Map<GameCue, number>();
  const lastFelt = new Map<GameCue, number>();
  const shouldEmit = (cache: Map<GameCue, number>, cue: GameCue): boolean => {
    const now = args.clock.now();
    const last = cache.get(cue);
    if (last !== undefined && now - last < GAME_CUE_COOLDOWN_MS) return false;
    if (cache.size >= MAX_TRACKED_GAME_CUES) cache.clear();
    cache.set(cue, now);
    return true;
  };
  const currentTheme = () => untrack(() => args.theme?.());
  const emitHaptic = (cue: GameCue): void => {
    untrack(() => args.haptics?.[GAME_CUE_HAPTICS[cue]]());
  };
  return {
    play: (cue) => {
      if (!shouldEmit(lastPlayed, cue)) return;
      const slot = ladder.slotFor(cue);
      if (args.playCue !== undefined) {
        untrack(() => args.playCue?.(cue, slot));
      } else {
        const sound = gameCueSoundFor(cue, currentTheme());
        if (sound !== null) untrack(() => args.play(sound, slot));
      }
      emitHaptic(cue);
    },
    feel: (cue) => {
      if (!shouldEmit(lastFelt, cue)) return;
      emitHaptic(cue);
    },
    ambience: (theme) => {
      const sound = gameAmbienceSoundFor(theme, currentTheme());
      if (sound === null) return () => undefined;
      const stop = untrack(() => args.startMusic?.(sound));
      return stop === undefined ? () => undefined : () => untrack(stop);
    },
  };
}

export type ArbitratedGameCuePort = GameCuePort & {
  readonly dispose?: () => void;
};

const PROTECTED_PENDING_CUES: ReadonlySet<GameCue> = new Set<GameCue>([
  'checkmate',
  'stalemate',
  'win',
  'lose',
  'draw',
  'resign',
  'time-expired',
  'game-end',
]);

type ScheduledBeat = {
  readonly cue: GameCue;
  readonly handle: unknown;
};

function isSupersedingArc(chosen: readonly GameCue[], first: GameCue): boolean {
  return (
    chosen.length > 1 ||
    LAUNCH_PRELUDE_CUES.has(first) ||
    PROTECTED_PENDING_CUES.has(first)
  );
}

function pruneUnprotectedBeats(
  scheduled: readonly ScheduledBeat[],
  timers: Timers
): ScheduledBeat[] {
  const kept: ScheduledBeat[] = [];
  for (const beat of scheduled) {
    if (PROTECTED_PENDING_CUES.has(beat.cue)) {
      kept.push(beat);
    } else {
      timers.clearTimeout(beat.handle);
    }
  }
  return kept;
}

function createCueSequencer(
  base: GameCuePort,
  timers: Timers | undefined
): {
  readonly dispatch: (chosen: readonly GameCue[]) => void;
  readonly clear: () => void;
} {
  let scheduled: ScheduledBeat[] = [];
  const clear = (): void => {
    if (timers === undefined) return;
    for (const beat of scheduled) timers.clearTimeout(beat.handle);
    scheduled = [];
  };
  const scheduleBeat = (cue: GameCue, delayMs: number): void => {
    if (delayMs <= 0 || timers === undefined) {
      base.play(cue);
      return;
    }
    const handle = timers.setTimeout(() => {
      scheduled = scheduled.filter((item) => item.handle !== handle);
      base.play(cue);
    }, delayMs);
    scheduled.push({ cue, handle });
  };
  const dispatch = (chosen: readonly GameCue[]): void => {
    const [first] = chosen;
    if (first === undefined) return;
    if (timers === undefined) {
      for (const each of chosen) base.play(each);
      return;
    }
    if (isSupersedingArc(chosen, first)) {
      scheduled = pruneUnprotectedBeats(scheduled, timers);
    }
    let offsetMs = sequenceLeadDelayMs(first);
    if (chosen.length === 1 && offsetMs === 0) {
      base.play(first);
      return;
    }
    for (const [index, each] of chosen.entries()) {
      scheduleBeat(each, offsetMs);
      offsetMs += sequenceGapAfter(each, chosen[index + 1]);
    }
  };
  return { dispatch, clear };
}

export function createArbitratedGameCuePort(args: {
  readonly clock: Clock;
  readonly timers?: Timers | undefined;
  readonly play: (sound: SoundId, variantSlot?: number) => void;
  readonly playCue?: (cue: GameCue, variantSlot?: number) => void;
  readonly haptics?: HapticsPort | undefined;
  readonly startMusic?: (sound: SoundId) => () => void;
  readonly theme?: () => SoundThemeId | undefined;
}): ArbitratedGameCuePort {
  const base = createGameCuePort(args);
  const sequencer = createCueSequencer(base, args.timers);
  let pending: GameCue[] = [];
  return {
    play: (cue) => {
      const start = pending.length === 0;
      pending.push(cue);
      if (!start) return;
      queueMicrotask(() => {
        const chosen = selectCueArc(pending, args.timers, args.theme?.());
        pending = [];
        sequencer.dispatch(chosen);
      });
    },
    ...(base.feel !== undefined ? { feel: base.feel } : {}),
    ...(base.ambience !== undefined ? { ambience: base.ambience } : {}),
    dispose: () => {
      pending = [];
      sequencer.clear();
    },
  };
}

export type GameSensoryProviderProps = {
  /** Optional haptics port override for testing; defaults to ancestor haptics. */
  readonly haptics?: HapticsPort | undefined;
  readonly children: JSX.Element;
};

/**
 * Provides arbitrated, choreographed gameplay sound and tactile cue feedback
 * bound to the design system's sound engine, active theme, haptic policy, and
 * reduced-motion preference.
 */
export function GameSensoryProvider(
  props: GameSensoryProviderProps
): JSX.Element {
  const engine = useOptionalSoundEngine();
  const clock = useClock();
  const timers = useTimers();
  const colorScheme = useOptionalColorScheme();
  const inheritedHaptics = useOptionalHaptics();
  const reducedMotion = useOptionalReducedMotion();
  const guardedHaptics = createGatedHaptics(
    () => props.haptics ?? inheritedHaptics,
    () => reducedMotion?.() !== true
  );
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    theme: () => colorScheme?.(),
    play: (sound, variantSlot) => engine?.().play(sound, { variantSlot }),
    playCue: (cue, variantSlot) => {
      engine?.().playEvent(`game.${cue}`, { variantSlot });
    },
    haptics: guardedHaptics,
    startMusic: (sound) => engine?.().startMusic(sound) ?? (() => undefined),
  });
  onCleanup(() => port.dispose?.());
  return (
    <GameCuePortProvider port={port}>{props.children}</GameCuePortProvider>
  );
}
