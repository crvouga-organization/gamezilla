import type { Timers } from '@pkgs/clock-shared-ts/types';
import { SONIC_LAYER_NAMES } from '@pkgs/sounds-shared-ts/sonic-identity';
import type { SoundThemeId } from '@pkgs/sounds-shared-ts/sound-presets';
import { sounds } from '@pkgs/sounds-shared-ts/sounds.generated';
import type {
  GameCuePlayOptions,
  GameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCue } from '@pkgs/turn-game-shared-ts/game-cue';
import { endingGap, withFinalImpact } from './ending-cues';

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
  const family = sounds.forEvent(`game.${cue}`, theme);
  return family === null ? 0 : SONIC_LAYER_NAMES.indexOf(family.layer);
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

export function selectCueArc(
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
  return [...(keepLaunch ? launch : []), ...beats, ...top];
}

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

export type CueDispatchOptions = ReadonlyMap<GameCue, GameCuePlayOptions>;

export function createCueSequencer(
  base: GameCuePort,
  timers: Timers | undefined
): {
  readonly dispatch: (
    chosen: readonly GameCue[],
    options?: CueDispatchOptions
  ) => void;
  readonly clear: () => void;
} {
  let scheduled: ScheduledBeat[] = [];
  const clear = (): void => {
    if (timers === undefined) return;
    for (const beat of scheduled) timers.clearTimeout(beat.handle);
    scheduled = [];
  };
  const scheduleBeat = (
    cue: GameCue,
    delayMs: number,
    options?: GameCuePlayOptions
  ): void => {
    if (delayMs <= 0 || timers === undefined) {
      base.play(cue, options);
      return;
    }
    const handle = timers.setTimeout(() => {
      scheduled = scheduled.filter((item) => item.handle !== handle);
      base.play(cue, options);
    }, delayMs);
    scheduled.push({ cue, handle });
  };
  const dispatch = (
    chosen: readonly GameCue[],
    options?: CueDispatchOptions
  ): void => {
    const [first] = chosen;
    if (first === undefined) return;
    if (timers === undefined) {
      for (const each of chosen) base.play(each, options?.get(each));
      return;
    }
    if (isSupersedingArc(chosen, first)) {
      scheduled = pruneUnprotectedBeats(scheduled, timers);
    }
    let offsetMs = sequenceLeadDelayMs(first);
    if (chosen.length === 1 && offsetMs === 0) {
      base.play(first, options?.get(first));
      return;
    }
    for (const [index, each] of chosen.entries()) {
      scheduleBeat(each, offsetMs, options?.get(each));
      offsetMs += sequenceGapAfter(each, chosen[index + 1]);
    }
  };
  return { dispatch, clear };
}
