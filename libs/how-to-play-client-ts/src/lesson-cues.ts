import type { CoachPrompt } from '@pkgs/game-coach-client-ts/guidance';
import {
  lessonSetback,
  type PracticeVoice,
  practicePrompt,
} from '@pkgs/game-coach-shared-ts/practice-voice';
import type { GameCue, GameCues } from '@pkgs/turn-game-shared-ts/game-cue';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';

export type LessonCueSnapshot = {
  readonly run: string;
  readonly position: string | undefined;
  readonly definition: string | undefined;
  readonly moveCount: number;
  readonly lastAction: string | null;
  readonly retries: number;
  readonly hint: boolean;
  readonly challenge: boolean;
  readonly complete: boolean;
  readonly courseComplete: boolean;
  readonly watching: boolean;
};

function moveCues(
  before: LessonCueSnapshot,
  now: LessonCueSnapshot,
  cues: GameCues | undefined
): readonly GameCue[] {
  if (now.moveCount <= before.moveCount) return [];
  if (before.position === undefined || now.position === undefined) return [];
  if (typeof cues !== 'function') return [];
  const emitted = cues({
    before: before.position,
    after: now.position,
    action: now.lastAction,
    mover: now.watching ? 'watcher' : 'viewer',
    definition: now.definition,
  });
  if (emitted.length > 0) return emitted;
  return now.complete ? [] : ['puzzle-correct'];
}

function transitionCues(
  before: LessonCueSnapshot,
  now: LessonCueSnapshot,
  cues: GameCues | undefined
): readonly GameCue[] {
  if (before.run !== now.run) return [];
  const emitted: GameCue[] = [...moveCues(before, now, cues)];
  if (now.retries > before.retries) emitted.push('puzzle-wrong');
  if (!before.hint && now.hint) emitted.push('puzzle-hint');
  if (!before.complete && now.complete)
    emitted.push(now.courseComplete ? 'pack-completed' : 'puzzle-solved');
  return emitted;
}

/**
 * A lesson speaks like a puzzle (see practice-voice.ts): never because time
 * passed or a step went right, only to start, to answer a hint, to meet a
 * miss and to mark the finish.
 */
function progressVoice(
  before: LessonCueSnapshot,
  now: LessonCueSnapshot
): PracticeVoice | undefined {
  if (now.complete) {
    if (before.complete || now.moveCount <= before.moveCount) return;
    return {
      query: {
        concept: 'lessonCompleted',
        courseComplete: now.courseComplete,
        usedHint: now.hint,
        retried: now.retries > 1,
      },
    };
  }
  if (now.hint && !before.hint) return { query: { concept: 'lessonHint' } };
  if (now.retries > before.retries) return lessonSetback(now.retries, now.hint);
  if (now.moveCount > before.moveCount)
    return { query: { concept: 'observing' } };
  return undefined;
}

function lessonVoice(
  before: LessonCueSnapshot | undefined,
  now: LessonCueSnapshot
): PracticeVoice | undefined {
  if (now.watching || now.position === undefined) return;
  if (
    before?.position !== undefined &&
    before.run === now.run &&
    !before.watching
  )
    return progressVoice(before, now);
  if (now.complete) return;
  return {
    query: { concept: 'lessonStarted', challenge: now.challenge && !now.hint },
  };
}

export function useLessonCues(args: {
  readonly snapshot: Accessor<LessonCueSnapshot>;
  readonly cues: Accessor<GameCues | undefined>;
  readonly onCue: Accessor<((cue: GameCue) => void) | undefined>;
}): Accessor<CoachPrompt | undefined> {
  const [prompt, setPrompt] = createSignal<CoachPrompt>();
  createEffect(args.snapshot, (now, before) => {
    const voice = lessonVoice(before, now);
    if (voice) {
      setPrompt({
        scope: 'lesson',
        key: [now.run, now.moveCount, now.retries, now.hint].join(':'),
        ...practicePrompt(voice),
      });
    } else if (
      now.watching ||
      now.position === undefined ||
      before?.run !== now.run
    ) {
      setPrompt(undefined);
    }
    if (before === undefined) return;
    untrack(() => {
      const play = args.onCue();
      if (play === undefined) return;
      for (const cue of transitionCues(before, now, args.cues())) play(cue);
    });
  });
  return prompt;
}
