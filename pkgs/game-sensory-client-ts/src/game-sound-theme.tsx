import { useClock } from '@pkgs/clock-client-ts/solid';
import type { Clock } from '@pkgs/clock-shared-ts/types';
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

export const GAME_CUE_SOUNDS: Readonly<Record<GameCue, SoundId>> = {
  searching: 'multiplayer.searching',
  'match-found': 'multiplayer.matchmakingFound',
  'game-start': 'multiplayer.gameStarting',
  'your-turn': 'gameplay.turnStart',
  'opponent-joined': 'social.playerJoined',
  'opponent-left': 'social.playerLeft',
  'countdown-tick': 'multiplayer.countdownTick',
  'countdown-final': 'multiplayer.countdownFinal',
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
  'card-deal': 'gameplay.cardDeal',
  'card-play': 'gameplay.cardPlay',
  'trick-taken': 'gameplay.trickTaken',
  'hearts-broken': 'gameplay.heartsBroken',
  'shoot-the-moon': 'gameplay.shootMoon',
  'wall-placed': 'gameplay.wallPlace',
  'path-extend': 'gameplay.pathExtend',
  'pair-connected': 'gameplay.pairConnected',
  'path-cut': 'gameplay.pathCut',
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
  'card-deal': 'selection',
  'card-play': 'light',
  'trick-taken': 'medium',
  'hearts-broken': 'heavy',
  'shoot-the-moon': 'success',
  'wall-placed': 'medium',
  'path-extend': 'selection',
  'pair-connected': 'heavy',
  'path-cut': 'medium',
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

function cueWeight(cue: GameCue): number {
  const layer = getSoundLayer(GAME_CUE_SOUNDS[cue]);
  return layer === undefined ? 0 : SONIC_LAYER_NAMES.indexOf(layer);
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

export function createArbitratedGameCuePort(args: {
  readonly clock: Clock;
  readonly play: (sound: SoundId) => void;
  readonly haptics?: HapticsPort | undefined;
  readonly startMusic?: (sound: SoundId) => () => void;
}): GameCuePort {
  const base = createGameCuePort(args);
  let pending: GameCue[] = [];
  return {
    play: (cue) => {
      const top = pending[0];
      if (top === undefined) {
        pending = [cue];
        queueMicrotask(() => {
          const chosen = pending;
          pending = [];
          for (const each of chosen) base.play(each);
        });
        return;
      }
      if (cueWeight(cue) > cueWeight(top)) pending = [cue];
      else if (cueWeight(cue) === cueWeight(top) && !pending.includes(cue))
        pending.push(cue);
    },
    ...(base.feel !== undefined ? { feel: base.feel } : {}),
    ...(base.ambience !== undefined ? { ambience: base.ambience } : {}),
  };
}

export type GameSensoryProviderProps = {
  /** Optional haptics port override for testing; defaults to ancestor haptics. */
  readonly haptics?: HapticsPort | undefined;
  readonly children: JSX.Element;
};

/**
 * Provides arbitrated gameplay sound and tactile cue feedback bound to the
 * design system's sound engine, haptic policy, and reduced-motion preference.
 */
export function GameSensoryProvider(
  props: GameSensoryProviderProps
): JSX.Element {
  const engine = useOptionalSoundEngine();
  const clock = useClock();
  const inheritedHaptics = useOptionalHaptics();
  const reducedMotion = useOptionalReducedMotion();
  const guardedHaptics = createGatedHaptics(
    () => props.haptics ?? inheritedHaptics,
    () => reducedMotion?.() !== true
  );
  const port = createArbitratedGameCuePort({
    clock,
    play: (sound) => engine?.().play(sound),
    haptics: guardedHaptics,
    startMusic: (sound) => engine?.().startMusic(sound) ?? (() => undefined),
  });
  return (
    <GameCuePortProvider port={port}>{props.children}</GameCuePortProvider>
  );
}
