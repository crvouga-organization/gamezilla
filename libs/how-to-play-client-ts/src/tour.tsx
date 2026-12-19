import type { LessonAttempt } from '@libs/spaces-shared-ts/games';
import {
  type CompanionMood,
  type CompanionPrompt,
  type CompanionSpeaker,
  Guidance,
} from '@pkgs/game-companion-client-ts/guidance';
import {
  Audience,
  GameActivity,
  GuidedPlay,
} from '@pkgs/game-ui-client-ts/game-activity';
import {
  type LessonResult,
  ReviewAchievement,
  useLessonResult,
} from '@pkgs/game-ui-client-ts/game-result/completion';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameCue, GameCues } from '@pkgs/turn-game-shared-ts/game-cue';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import {
  type Classroom,
  type ClassroomProgress,
  localClassroom,
  replayLesson,
} from './classroom';
import type { GameLesson, LessonStep } from './lesson';
import {
  LessonCompleteDialog,
  PracticeNext,
  PracticeSecondaryActions,
} from './lesson-complete-dialog';
import { useLessonCues } from './lesson-cues';
import { LessonExplanation } from './lesson-explanation';
import { nextIncompleteStep } from './navigation';
import { Syllabus } from './syllabus';

type PracticeProps = {
  title: string;
  lesson: GameLesson;
  step: LessonStep;
  index: number;
  total: number;
  speaker?: CompanionSpeaker | undefined;
  cues?: GameCues | undefined;
  onCue?: ((cue: GameCue) => void) | undefined;
  room: Classroom;
  attempt: LessonAttempt;
};

function usePractice(props: PracticeProps) {
  const played = createMemo(() =>
    replayLesson(props.step, props.attempt.moves)
  );
  const moveCount = () => props.attempt.moves.length;
  const complete = () => played()?.complete === true;
  const next = createMemo(() =>
    complete() && !props.room.watching()
      ? nextIncompleteStep(props.lesson, props.room, props.index)
      : undefined
  );
  const courseComplete = () =>
    complete() && !props.room.watching() && next() === undefined;
  const onNext = () => props.room.choose(next()?.id ?? null);
  const reveal = () => !props.step.challenge || props.attempt.hint;
  const authorized = () =>
    !props.room.watching() && !complete() && played() !== null;
  const act = (action: string) => {
    const before = played();
    if (!before || !authorized()) return;
    const stepIndex = moveCount();
    const next = props.step.play(before.position, action, stepIndex);
    props.room.change(
      next === null ? { kind: 'refused', action } : { kind: 'move', action }
    );
    if (
      next !== null &&
      (props.step.reachedGoal?.(next, stepIndex + 1) ?? true)
    ) {
      props.room.finish(props.step.id);
      if (props.step.challenge)
        props.room.recordReview?.(
          props.step.id,
          props.attempt.hint || props.attempt.retries > 0 ? 'assisted' : 'clean'
        );
    }
  };
  return {
    played,
    moveCount,
    complete,
    courseComplete,
    onNext,
    reveal,
    authorized,
    act,
  };
}

function LessonControls(
  props: {
    readonly lesson: Pick<PracticeProps, 'room' | 'step'>;
  } & {
    courseComplete: boolean;
    reveal: boolean;
    complete: boolean;
    resultAvailable: boolean;
    dialog: LessonResult;
  }
): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.resultAvailable}>
        <ReviewAchievement result={props.dialog} />
      </Show>
      <Show when={!props.lesson.room.watching()}>
        <Show when={!props.reveal && !props.complete}>
          <Action
            scope="item"
            purpose="alternative"
            label={t`Show hint`}
            task="hint"
            run={() => props.lesson.room.change({ kind: 'hint' })}
            dataSet={{ testid: 'practice-hint' }}
          />
        </Show>
        <Show
          when={
            props.complete &&
            props.lesson.room.saveFailed?.(props.lesson.step.id)
          }
        >
          <Action
            scope="choice"
            purpose="alternative"
            label={t`Retry saving progress`}
            run={() => props.lesson.room.finish(props.lesson.step.id)}
            dataSet={{ testid: 'practice-retry-save' }}
          />
        </Show>
        <PracticeSecondaryActions
          complete={props.complete}
          courseComplete={props.courseComplete}
          onRetry={() => props.lesson.room.choose(props.lesson.step.id)}
          onLeave={() => props.lesson.room.choose(null)}
        />
      </Show>
    </>
  );
}

function namedMistake(
  step: LessonStep,
  wrong: string | null,
  position: string,
  count: number
): string | undefined {
  if (wrong === null) return undefined;
  const specific = step.mistakePrompt?.(wrong, position, count);
  return specific ?? undefined;
}

function lessonPrompt(
  step: LessonStep,
  position: string,
  count: number,
  challenge: string | undefined
): string {
  if (count === 0 && challenge !== undefined) return challenge;
  return (
    step.nextPrompt?.(position, count, challenge === undefined) ??
    challenge ??
    step.prompt()
  );
}

type LessonGuidance = {
  readonly lesson: Pick<PracticeProps, 'attempt' | 'step' | 'speaker' | 'room'>;
} & {
  position: string | undefined;
  prompt: CompanionPrompt | undefined;
  complete: boolean;
  courseComplete: boolean;
};
function useLessonMessage(props: LessonGuidance) {
  const { t } = useLingui();
  return () => {
    const pos = props.position;
    const count = props.lesson.attempt.moves.length;
    if (pos === undefined)
      return t`This lesson position could not be restored. The host can restart the lesson.`;
    if (props.complete) return props.lesson.step.success();
    const challenge = props.lesson.step.challenge?.();
    const hideHint = challenge !== undefined && !props.lesson.attempt.hint;
    const prompt = lessonPrompt(
      props.lesson.step,
      pos,
      count,
      hideHint ? challenge : undefined
    );
    if (
      props.lesson.attempt.focus &&
      !hideHint &&
      props.lesson.step.focusPrompt
    )
      return props.lesson.step.focusPrompt(
        props.lesson.attempt.focus,
        pos,
        count
      );
    if (!props.lesson.attempt.refused) return prompt;
    return (
      namedMistake(
        props.lesson.step,
        props.lesson.attempt.wrongAction,
        pos,
        count
      ) ?? t`Try again. ${prompt}`
    );
  };
}
function LessonCompanion(props: LessonGuidance): JSX.Element {
  const { t } = useLingui();
  const message = useLessonMessage(props);
  const mood = (): CompanionMood => {
    if (props.courseComplete) return 'delighted';
    if (props.complete) return 'pleased';
    if (props.lesson.attempt.refused) return 'kind';
    return props.lesson.step.challenge && !props.lesson.attempt.hint
      ? 'curious'
      : 'calm';
  };
  return (
    <Guidance
      purpose="lesson"
      prompt={props.prompt}
      message={message()}
      contextKey={`${props.lesson.attempt.run}-${props.lesson.attempt.moves.length}-${props.lesson.attempt.retries}-${props.lesson.attempt.hint ? 1 : 0}`}
      speaker={props.lesson.speaker}
      mood={mood()}
      subject={
        <Narrative purpose="instruction">
          {props.complete
            ? t`Lesson complete`
            : props.lesson.room.watching()
              ? t`Host’s turn`
              : t`Your turn`}
        </Narrative>
      }
    />
  );
}

function PracticeFacts(props: {
  readonly title: string;
  readonly index: number;
  readonly total: number;
  readonly watching: boolean;
}): JSX.Element {
  return (
    <Section purpose="identity">
      <Show when={props.watching}>
        <Audience subject="lesson" />
      </Show>
      <Narrative purpose="annotation">
        <Trans>
          {props.title} · Lesson {props.index + 1} of {props.total}
        </Trans>
      </Narrative>
    </Section>
  );
}

function PracticeBoardSlot(props: {
  readonly lesson: Pick<PracticeProps, 'room' | 'step' | 'attempt'>;
  readonly state: ReturnType<typeof usePractice>;
}): JSX.Element {
  const complete = () => props.state.complete();
  return (
    <Section
      purpose="lesson"
      unavailable={complete() || props.lesson.room.watching()}
    >
      <props.lesson.step.Board
        position={props.state.played()?.position ?? props.lesson.step.initial()}
        lastAction={props.lesson.attempt.moves.at(-1) ?? null}
        moveCount={props.state.moveCount()}
        syncKey={props.lesson.attempt.retries}
        complete={complete()}
        onAction={props.state.act}
        readOnly={props.lesson.room.watching()}
        showGuide={props.state.reveal() && !complete()}
        onGuide={(focus) => {
          untrack(() => {
            if (
              props.state.authorized() &&
              props.lesson.attempt.focus !== focus
            )
              props.lesson.room.change({ kind: 'focus', focus });
          });
        }}
        onLeave={() => {
          if (!props.lesson.room.watching()) props.lesson.room.choose(null);
        }}
      />
    </Section>
  );
}

function usePracticeAudio(
  props: PracticeProps,
  state: ReturnType<typeof usePractice>
) {
  const snapshot = createMemo(() => ({
    run: props.attempt.run,
    position: state.played()?.position,
    definition: props.step.definition,
    moveCount: state.moveCount(),
    lastAction: props.attempt.moves.at(-1) ?? null,
    retries: props.attempt.retries,
    hint: props.attempt.hint,
    challenge: !!props.step.challenge,
    complete: state.complete(),
    courseComplete: state.courseComplete(),
    watching: props.room.watching(),
  }));
  return useLessonCues({
    snapshot,
    cues: () => props.cues,
    onCue: () => props.onCue,
  });
}

function PracticeCompletionModal(
  props: {
    readonly lesson: Pick<
      PracticeProps,
      'title' | 'step' | 'index' | 'total' | 'room' | 'attempt'
    >;
  } & {
    readonly onNext: () => void;
    readonly visible: boolean;
    readonly prompt: CompanionPrompt | undefined;
    readonly courseComplete: boolean;
    readonly dialog: LessonResult;
  }
): JSX.Element {
  const { t } = useLingui();
  const retryLabel = () => {
    if (!props.lesson.step.challenge) return undefined;
    if (props.lesson.attempt.hint) return t`Retry without hints`;
    if (props.lesson.attempt.retries > 0) return t`Retry without mistakes`;
    return undefined;
  };
  return (
    <Show when={props.visible}>
      <LessonCompleteDialog
        retryLabel={retryLabel()}
        state={props.dialog}
        prompt={props.prompt}
        title={props.lesson.title}
        step={props.lesson.step}
        index={props.lesson.index}
        total={props.lesson.total}
        courseComplete={props.courseComplete}
        watching={props.lesson.room.watching()}
        saveFailed={
          props.lesson.room.saveFailed?.(props.lesson.step.id) === true
        }
        onRetrySave={() => props.lesson.room.finish(props.lesson.step.id)}
        onNext={props.onNext}
        onRetry={() => props.lesson.room.choose(props.lesson.step.id)}
        onLeave={() => props.lesson.room.choose(null)}
      />
    </Show>
  );
}

function PracticeBody(props: {
  readonly practice: PracticeProps;
  readonly state: ReturnType<typeof usePractice>;
  readonly resultAvailable: boolean;
  readonly prompt: CompanionPrompt | undefined;
  readonly dialog: LessonResult;
}): JSX.Element {
  return (
    <GuidedPlay
      task="lesson"
      controlsCovered={props.dialog.open()}
      objective={
        <LessonCompanion
          lesson={props.practice}
          prompt={props.dialog.open() ? undefined : props.prompt}
          position={props.state.played()?.position}
          complete={props.state.complete()}
          courseComplete={props.state.courseComplete()}
        />
      }
      primaryAction={
        <Show when={!props.practice.room.watching() && props.state.complete()}>
          <PracticeNext
            courseComplete={props.state.courseComplete()}
            onNext={props.state.onNext}
          />
        </Show>
      }
      commands={
        <LessonControls
          lesson={props.practice}
          courseComplete={props.state.courseComplete()}
          reveal={props.state.reveal()}
          complete={props.state.complete()}
          resultAvailable={props.resultAvailable}
          dialog={props.dialog}
        />
      }
      explanation={
        <LessonExplanation
          step={props.practice.step}
          complete={props.state.complete()}
        />
      }
    >
      <PracticeBoardSlot lesson={props.practice} state={props.state} />
    </GuidedPlay>
  );
}

function Practice(props: PracticeProps): JSX.Element {
  const state = usePractice(props);
  const { state: dialog, available } = useLessonResult(state.complete);
  const prompt = usePracticeAudio(props, state);
  return (
    <GameActivity
      activity="lesson"
      name={props.step.title()}
      facts={
        <PracticeFacts
          title={props.title}
          index={props.index}
          total={props.total}
          watching={props.room.watching()}
        />
      }
    >
      <PracticeBody
        practice={props}
        state={state}
        resultAvailable={available()}
        prompt={prompt()}
        dialog={dialog}
      />
      <PracticeCompletionModal
        onNext={state.onNext}
        lesson={props}
        visible={available()}
        prompt={
          dialog.open() && prompt()?.query.concept === 'lessonCompleted'
            ? prompt()
            : undefined
        }
        courseComplete={state.courseComplete()}
        dialog={dialog}
      />
    </GameActivity>
  );
}

export function ClassroomView(props: {
  title: string;
  lesson: GameLesson;
  speaker?: CompanionSpeaker | undefined;
  cues?: GameCues | undefined;
  onCue?: ((cue: GameCue) => void) | undefined;
  room: Classroom;
}): JSX.Element {
  const index = () =>
    props.lesson.findIndex((step) => step.id === props.room.board()?.lesson);
  const selected = (): string | undefined => {
    const active = props.room.board();
    return index() >= 0 && active
      ? `${active.lesson}:${active.run}`
      : undefined;
  };
  return (
    <Show
      when={selected()}
      keyed
      fallback={
        <Syllabus title={props.title} lesson={props.lesson} room={props.room} />
      }
    >
      {(_run) => {
        const i = untrack(index);
        const step = props.lesson[i] ?? props.lesson[0];
        const attempt = () => props.room.board();
        return (
          <Show when={attempt()}>
            {(board) => (
              <Practice
                title={props.title}
                lesson={props.lesson}
                step={step}
                index={i}
                total={props.lesson.length}
                room={props.room}
                attempt={board()}
                speaker={props.speaker}
                cues={props.cues}
                onCue={props.onCue}
              />
            )}
          </Show>
        );
      }}
    </Show>
  );
}

export function GameHowToPlayView(props: {
  title: string;
  gameId: string;
  lesson: GameLesson;
  activeId: string | undefined;
  speaker?: CompanionSpeaker | undefined;
  cues?: GameCues | undefined;
  onCue?: ((cue: GameCue) => void) | undefined;
  progress?: ClassroomProgress | undefined;
  onOpen: (id: string) => void;
  onSyllabus: () => void;
}): JSX.Element {
  const room = localClassroom(props);
  return (
    <ClassroomView
      title={props.title}
      lesson={props.lesson}
      speaker={props.speaker}
      cues={props.cues}
      onCue={props.onCue}
      room={room}
    />
  );
}
