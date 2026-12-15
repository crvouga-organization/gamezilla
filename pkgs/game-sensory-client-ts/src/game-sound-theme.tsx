import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { useOptionalHaptics } from '@pkgs/device-client-ts/solid';
import {
  createGatedHaptics,
  type HapticKind,
  type HapticsPort,
} from '@pkgs/device-shared-ts/haptics';
import { useOptionalSoundEngine } from '@pkgs/sounds-client-ts/solid';
import { SONIC_LAYER_NAMES } from '@pkgs/sounds-shared-ts/sonic-identity';
import type { SoundId } from '@pkgs/sounds-shared-ts/sound-id';
import { getSoundLayer } from '@pkgs/sounds-shared-ts/sound-layers';
import {
  type GameCuePort,
  GameCuePortProvider,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type {
  GameAmbienceTheme,
  GameCue,
} from '@pkgs/turn-game-shared-ts/game-cue';
import { useOptionalReducedMotion } from '@pkgs/ui-root-client-ts/theme-context';
import type { JSX } from '@solidjs/web';
import { onCleanup } from 'solid-js';

export const GAME_CUE_SOUNDS: Readonly<Record<GameCue, SoundId>> = {
  searching: 'multiplayer.searching',
  'match-found': 'multiplayer.matchmakingFound',
  'game-start': 'multiplayer.gameStarting',
  'your-turn': 'gameplay.turnStart',
  'opponent-joined': 'social.playerJoined',
  'opponent-left': 'social.playerLeft',
  'countdown-tick': 'multiplayer.countdownTick',
  'countdown-final': 'multiplayer.countdownFinal',
  'clock-tick': 'gameplay.clockTick',
  'low-on-time': 'gameplay.timerWarning',
  'time-expired': 'gameplay.timerExpired',
  win: 'gameplay.victory',
  lose: 'gameplay.defeat',
  draw: 'gameplay.draw',
  resign: 'gameplay.resign',
  'game-end': 'multiplayer.gameEnded',
  'draw-offer': 'gameplay.drawOffer',
  rematch: 'gameplay.rematch',
  'spectator-joined': 'multiplayer.spectatorJoined',
  refused: 'gameplay.invalidMove',
  select: 'gameplay.select',
  deselect: 'gameplay.deselect',
  move: 'gameplay.move',
  capture: 'gameplay.capture',
  check: 'chess.check',
  checkmate: 'chess.checkmate',
  stalemate: 'chess.stalemate',
  castle: 'chess.castle',
  promote: 'chess.promote',
  place: 'gameplay.place',
  push: 'gameplay.push',
  drop: 'gameplay.drop',
  land: 'gameplay.land',
  'shot-fired': 'gameplay.shotFired',
  hit: 'gameplay.hit',
  miss: 'gameplay.miss',
  sunk: 'gameplay.sunk',
  'sonar-ping': 'gameplay.sonarPing',
  'ship-place': 'gameplay.shipPlace',
  'ship-rotate': 'gameplay.shipRotate',
  'fleet-ready': 'gameplay.fleetReady',
  'card-deal': 'gameplay.cardDeal',
  'card-pass': 'gameplay.cardPass',
  'card-play': 'gameplay.cardPlay',
  'trick-taken': 'gameplay.trickTaken',
  'hearts-broken': 'gameplay.heartsBroken',
  'queen-of-spades': 'gameplay.queenOfSpades',
  'shoot-the-moon': 'gameplay.shootMoon',
  'wall-placed': 'gameplay.wallPlace',
  'pawn-jump': 'gameplay.pawnJump',
  'path-extend': 'gameplay.pathExtend',
  'pair-connected': 'gameplay.pairConnected',
  'path-cut': 'gameplay.pathCut',
  'tile-place': 'gameplay.tilePlace',
  'tile-remove': 'gameplay.tileRemove',
  'word-accepted': 'gameplay.wordAccepted',
  'word-rejected': 'gameplay.wordRejected',
  'crate-home': 'gameplay.crateHome',
  serve: 'gameplay.serve',
  'bounce-paddle': 'gameplay.bouncePaddle',
  'bounce-wall': 'gameplay.bounceWall',
  steer: 'gameplay.steer',
  crash: 'gameplay.crash',
  point: 'gameplay.scoreIncrease',
  danger: 'gameplay.danger',
  combo: 'gameplay.combo',
  'puzzle-correct': 'gameplay.puzzleCorrect',
  'puzzle-wrong': 'gameplay.puzzleWrong',
  'puzzle-solved': 'gameplay.puzzleSolved',
  'pack-completed': 'gameplay.packCompleted',
  'puzzle-hint': 'gameplay.puzzleHint',
  'rating-gain': 'gameplay.ratingGain',
  'rating-loss': 'gameplay.ratingLoss',
};

export const GAME_CUE_HAPTICS: Readonly<Record<GameCue, HapticKind>> = {
  searching: 'selection',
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
  Record<GameAmbienceTheme, SoundId>
> = {
  'battleship-ocean': 'music.battleshipOcean',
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

function cueWeight(cue: GameCue): number {
  const layer = getSoundLayer(GAME_CUE_SOUNDS[cue]);
  return layer === undefined ? 0 : SONIC_LAYER_NAMES.indexOf(layer);
}

function sequenceLeadDelayMs(first: GameCue): number {
  return first === 'checkmate' || first === 'stalemate'
    ? BOARD_ENDING_LEAD_DELAY_MS
    : 0;
}

function sequenceGapAfter(cue: GameCue): number {
  return SEQUENCE_GAP_AFTER[cue] ?? DEFAULT_SEQUENCE_GAP_MS;
}

function selectCueArc(cues: readonly GameCue[]): readonly GameCue[] {
  if (cues.length <= 1) return cues;
  const maxWeight = Math.max(...cues.map(cueWeight));
  const top: GameCue[] = [];
  const dramatic: GameCue[] = [];
  const launch: GameCue[] = [];
  const seen = new Set<GameCue>();
  for (const cue of cues) {
    if (seen.has(cue)) continue;
    seen.add(cue);
    if (cueWeight(cue) === maxWeight) {
      top.push(cue);
    } else if (DRAMATIC_MILESTONE_CUES.has(cue)) {
      dramatic.push(cue);
    } else if (LAUNCH_PRELUDE_CUES.has(cue)) {
      launch.push(cue);
    }
  }
  const keepLaunch =
    launch.length > 0 &&
    (dramatic.length > 0 ||
      top.some((cue) => LAUNCH_CONSEQUENCE_CUES.has(cue)));
  return [...(keepLaunch ? launch : []), ...dramatic, ...top];
}

export function createGameCuePort(args: {
  readonly clock: Clock;
  readonly play: (sound: SoundId) => void;
  readonly haptics?: HapticsPort | undefined;
  readonly startMusic?: (sound: SoundId) => () => void;
}): GameCuePort {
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
  const emitHaptic = (cue: GameCue): void => {
    args.haptics?.[GAME_CUE_HAPTICS[cue]]();
  };
  return {
    play: (cue) => {
      if (!shouldEmit(lastPlayed, cue)) return;
      args.play(GAME_CUE_SOUNDS[cue]);
      emitHaptic(cue);
    },
    feel: (cue) => {
      if (!shouldEmit(lastFelt, cue)) return;
      emitHaptic(cue);
    },
    ambience: (theme) =>
      args.startMusic?.(GAME_AMBIENCE_SOUNDS[theme]) ?? (() => undefined),
  };
}

export type ArbitratedGameCuePort = GameCuePort & {
  readonly dispose?: () => void;
};

function createCueSequencer(
  base: GameCuePort,
  timers: Timers | undefined
): {
  readonly dispatch: (chosen: readonly GameCue[]) => void;
  readonly clear: () => void;
} {
  let scheduled: unknown[] = [];
  const clear = (): void => {
    if (timers === undefined) return;
    for (const handle of scheduled) timers.clearTimeout(handle);
    scheduled = [];
  };
  const dispatch = (chosen: readonly GameCue[]): void => {
    const [first] = chosen;
    if (first === undefined) return;
    if (timers === undefined) {
      for (const each of chosen) base.play(each);
      return;
    }
    let offsetMs = sequenceLeadDelayMs(first);
    if (chosen.length === 1 && offsetMs === 0) {
      base.play(first);
      return;
    }
    for (const each of chosen) {
      if (offsetMs <= 0) {
        base.play(each);
      } else {
        const handle = timers.setTimeout(() => {
          scheduled = scheduled.filter((item) => item !== handle);
          base.play(each);
        }, offsetMs);
        scheduled.push(handle);
      }
      offsetMs += sequenceGapAfter(each);
    }
  };
  return { dispatch, clear };
}

export function createArbitratedGameCuePort(args: {
  readonly clock: Clock;
  readonly timers?: Timers | undefined;
  readonly play: (sound: SoundId) => void;
  readonly haptics?: HapticsPort | undefined;
  readonly startMusic?: (sound: SoundId) => () => void;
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
        const chosen = selectCueArc(pending);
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
 * bound to the design system's sound engine, haptic policy, and reduced-motion preference.
 */
export function GameSensoryProvider(
  props: GameSensoryProviderProps
): JSX.Element {
  const engine = useOptionalSoundEngine();
  const clock = useClock();
  const timers = useTimers();
  const inheritedHaptics = useOptionalHaptics();
  const reducedMotion = useOptionalReducedMotion();
  const guardedHaptics = createGatedHaptics(
    () => props.haptics ?? inheritedHaptics,
    () => reducedMotion?.() !== true
  );
  const port = createArbitratedGameCuePort({
    clock,
    timers,
    play: (sound) => engine?.().play(sound),
    haptics: guardedHaptics,
    startMusic: (sound) => engine?.().startMusic(sound) ?? (() => undefined),
  });
  onCleanup(() => port.dispose?.());
  return (
    <GameCuePortProvider port={port}>{props.children}</GameCuePortProvider>
  );
}
