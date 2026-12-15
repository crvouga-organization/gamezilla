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
import { Syllabus } from './syllabus';

function PracticeActions(props: {
  complete: boolean;
  last: boolean;
  onNext: () => void;
  onRetry: () => void;
  onLeave: () => void;
}) {
  return (
    <Section purpose="actions">
      <Show when={props.complete}>
        <PracticeNext last={props.last} onNext={props.onNext} />
      </Show>
      <PracticeSecondaryActions
        complete={props.complete}
        last={props.last}
        onRetry={props.onRetry}
        onLeave={props.onLeave}
      />
    </Section>
  );
}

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
  onNext: () => void;
};

function usePractice(props: PracticeProps) {
  const played = createMemo(() =>
    replayLesson(props.step, props.attempt.moves)
  );
  const moveCount = () => props.attempt.moves.length;
  const complete = () => played()?.complete === true;
  const courseComplete = () =>
    complete() &&
    !props.room.watching() &&
    props.lesson.every(
      (entry) => entry.id === props.step.id || props.room.completed(entry.id)
    );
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
    )
      props.room.finish(props.step.id);
  };
  return {
    played,
    moveCount,
    complete,
    courseComplete,
    reveal,
    authorized,
    act,
  };
}

function LessonControls(
  props: {
    readonly lesson: Pick<
      PracticeProps,
      'room' | 'step' | 'index' | 'total' | 'onNext'
    >;
  } & {
    reveal: boolean;
    complete: boolean;
    modalOpen: boolean;
    resultAvailable: boolean;
    dialog: LessonResult;
  }
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={!props.modalOpen}>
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
            label={t`Retry saving progress`}
            run={() => props.lesson.room.finish(props.lesson.step.id)}
            dataSet={{ testid: 'practice-retry-save' }}
          />
        </Show>
        <PracticeActions
          complete={props.complete}
          last={props.lesson.index + 1 === props.lesson.total}
          onRetry={() => props.lesson.room.choose(props.lesson.step.id)}
          onLeave={() => props.lesson.room.choose(null)}
          onNext={props.lesson.onNext}
        />
      </Show>
    </Show>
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
  if (count > 0 && step.nextPrompt) return step.nextPrompt(position, count);
  return challenge ?? step.nextPrompt?.(position, count) ?? step.prompt();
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

function PracticeBoardSlot(
  props: {
    readonly lesson: Pick<PracticeProps, 'room' | 'step' | 'attempt'>;
  } & {
    readonly position: string;
    readonly moveCount: number;
    readonly complete: boolean;
    readonly reveal: boolean;
    readonly authorized: boolean;
    readonly onAction: (action: string) => void;
  }
): JSX.Element {
  return (
    <Section
      purpose="lesson"
      unavailable={props.complete || props.lesson.room.watching()}
    >
      <props.lesson.step.Board
        position={props.position}
        lastAction={props.lesson.attempt.moves.at(-1) ?? null}
        moveCount={props.moveCount}
        syncKey={props.lesson.attempt.retries}
        complete={props.complete}
        onAction={props.onAction}
        readOnly={props.lesson.room.watching()}
        showGuide={props.reveal && !props.complete}
        onGuide={(focus) => {
          untrack(() => {
            if (props.authorized && props.lesson.attempt.focus !== focus)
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
      'title' | 'step' | 'index' | 'total' | 'room' | 'onNext'
    >;
  } & {
    readonly visible: boolean;
    readonly prompt: CompanionPrompt | undefined;
    readonly courseComplete: boolean;
    readonly dialog: LessonResult;
  }
): JSX.Element {
  return (
    <Show when={props.visible}>
      <LessonCompleteDialog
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
        onNext={props.lesson.onNext}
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
      objective={
        <LessonCompanion
          lesson={props.practice}
          prompt={props.dialog.open() ? undefined : props.prompt}
          position={props.state.played()?.position}
          complete={props.state.complete()}
          courseComplete={props.state.courseComplete()}
        />
      }
      commands={
        <LessonControls
          lesson={props.practice}
          reveal={props.state.reveal()}
          complete={props.state.complete()}
          modalOpen={props.dialog.open()}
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
      <PracticeBoardSlot
        lesson={props.practice}
        position={
          props.state.played()?.position ?? props.practice.step.initial()
        }
        moveCount={props.state.moveCount()}
        complete={props.state.complete()}
        reveal={props.state.reveal()}
        authorized={props.state.authorized()}
        onAction={props.state.act}
      />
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
                onNext={() =>
                  props.room.choose(props.lesson[i + 1]?.id ?? null)
                }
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
