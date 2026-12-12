import { SpectatorIndicator } from '@pkgs/game-ui-client-ts/spectator-indicator';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { EmbeddedScreen } from '@pkgs/ui-root-client-ts/embedded-screen';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import { MenuSection } from '@pkgs/ui-root-client-ts/menu-section';
import { ProgressBar } from '@pkgs/ui-root-client-ts/progress-bar';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';
import { Status } from '@pkgs/ui-root-client-ts/semantic-status';
import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';

import { For, Show } from 'solid-js';
import type { Classroom } from './classroom';
import type { GameLesson, LessonStep } from './lesson';

function progressReady(room: Classroom): boolean {
  return room.watching() || room.ready?.() !== false;
}

function completedCount(lesson: GameLesson, room: Classroom): number {
  return lesson.filter((step) => room.completed(step.id)).length;
}

function LessonRow(props: {
  lesson: GameLesson;
  step: LessonStep;
  room: Classroom;
}) {
  const { t } = useLingui();
  const number = () => props.lesson.indexOf(props.step) + 1;
  const done = () =>
    !props.room.watching() && props.room.completed(props.step.id);
  return (
    <MenuRow
      leading={
        <Status
          meaning={done() ? 'success' : 'neutral'}
          label={String(number())}
        />
      }
      title={props.step.title()}
      caption={props.step.objective()}
      value={done() ? t`Completed` : undefined}
      onClick={
        props.room.watching()
          ? undefined
          : () => props.room.choose(props.step.id)
      }
      hideChevron={props.room.watching()}
      dataSet={{ testid: `practice-lesson-${number()}` }}
    />
  );
}

function LessonGroup(props: {
  lesson: GameLesson;
  room: Classroom;
  challenge: boolean;
}) {
  const { t } = useLingui();
  const steps = () =>
    props.lesson.filter((step) => Boolean(step.challenge) === props.challenge);
  return (
    <Show when={steps().length > 0}>
      <MenuSection
        title={props.challenge ? t`Skill checks` : t`Guided lessons`}
      >
        <For each={steps()}>
          {(step) => (
            <LessonRow lesson={props.lesson} step={step} room={props.room} />
          )}
        </For>
      </MenuSection>
    </Show>
  );
}

function CourseContinue(props: { lesson: GameLesson; room: Classroom }) {
  const { t } = useLingui();
  const count = () => completedCount(props.lesson, props.room);
  const next = () =>
    props.lesson.find((step) => !props.room.completed(step.id));
  return (
    <>
      <ProgressBar
        accessibleLabel={t`Course progress`}
        progress={count() / props.lesson.length}
        tone={count() === props.lesson.length ? 'success' : 'tint'}
      />
      <Show
        when={next()}
        fallback={
          <Narrative
            purpose="annotation"
            dataSet={{ testid: 'practice-course-complete' }}
          >
            <Trans>
              Course complete. Choose any lesson below to practice again.
            </Trans>
          </Narrative>
        }
      >
        {(step) => (
          <Action
            label={count() === 0 ? t`Start course` : t`Continue course`}
            run={() => props.room.choose(step().id)}
            dataSet={{ testid: 'practice-continue' }}
          />
        )}
      </Show>
    </>
  );
}

function CourseBody(props: { lesson: GameLesson; room: Classroom }) {
  return (
    <>
      <Show when={props.room.watching()}>
        <StackHorizontal align="center" gap="sm">
          <SpectatorIndicator />
          <Narrative purpose="annotation">
            <Trans>The host leads the classroom for this space.</Trans>
          </Narrative>
        </StackHorizontal>
      </Show>
      <Show when={!props.room.watching()}>
        <CourseContinue lesson={props.lesson} room={props.room} />
      </Show>
      <LessonGroup lesson={props.lesson} room={props.room} challenge={false} />
      <LessonGroup lesson={props.lesson} room={props.room} challenge={true} />
    </>
  );
}

export function Syllabus(props: {
  title: string;
  lesson: GameLesson;
  room: Classroom;
}) {
  const { t } = useLingui();
  const ready = () => progressReady(props.room);
  const count = () => completedCount(props.lesson, props.room);
  return (
    <EmbeddedScreen
      screenId="game-how-to-play"
      title={<Trans>{props.title} classroom</Trans>}
      subtitle={
        props.room.watching()
          ? t`Watching the host choose a lesson`
          : ready()
            ? t`${count()} of ${props.lesson.length} lessons complete`
            : t`Loading course progress`
      }
      dataSet={{ testid: 'game-how-to-play' }}
    >
      <Show
        when={ready()}
        fallback={<Loading scope="page" caption={t`Loading course progress`} />}
      >
        <CourseBody lesson={props.lesson} room={props.room} />
      </Show>
    </EmbeddedScreen>
  );
}
