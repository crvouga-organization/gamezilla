import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameCue, GameCues } from '@platform/turn-game-shared/game-cue';
import type { CompanionPrompt } from '@product/game-companion-client/guidance';
import {
  lessonSetback,
  type PracticeVoice,
  practicePrompt,
} from '@product/game-companion-shared/practice-voice';
import { type Accessor, createSignal, untrack } from 'solid-js';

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
  if (now.retries > before.retries)
    return lessonSetback({ retries: now.retries, hinted: now.hint });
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

function isExactOnlyLessonConcept(concept: string): boolean {
  return (
    concept === 'lessonStarted' ||
    concept === 'lessonAttempt' ||
    concept === 'lessonHint'
  );
}

export function useLessonCues(args: {
  readonly snapshot: Accessor<LessonCueSnapshot>;
  readonly cues: Accessor<GameCues | undefined>;
  readonly onCue: Accessor<((cue: GameCue) => void) | undefined>;
}): Accessor<CompanionPrompt | undefined> {
  const [prompt, setPrompt] = createSignal<CompanionPrompt>();
  createSteadyEffect(args.snapshot, (now, before) => {
    const voice = lessonVoice(before, now);
    if (voice) {
      setPrompt({
        scope: 'lesson',
        key: [now.run, now.moveCount, now.retries, now.hint].join(':'),
        ...(isExactOnlyLessonConcept(voice.query.concept)
          ? { exactOnly: true }
          : {}),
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
