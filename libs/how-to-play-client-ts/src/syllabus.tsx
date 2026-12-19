import { Audience } from '@pkgs/game-ui-client-ts/game-activity';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  type ProgressionListItem,
  ProgressionSteps,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Activity,
  Progress,
  type ProgressSegmentState,
} from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Loading, Subject } from '@pkgs/ui-semantic-client-ts/semantic-state';

import { createMemo, Show } from 'solid-js';
import type { Classroom } from './classroom';
import type { GameLesson, LessonStep } from './lesson';

function progressReady(room: Classroom): boolean {
  return room.watching() || room.ready?.() !== false;
}

function completedCount(lesson: GameLesson, room: Classroom): number {
  return lesson.filter((step) => room.completed(step.id)).length;
}

function nextIncompleteStep(
  lesson: GameLesson,
  room: Classroom
): LessonStep | undefined {
  return lesson.find((step) => !room.completed(step.id));
}

function LessonGroup(props: {
  lesson: GameLesson;
  room: Classroom;
  challenge: boolean;
}) {
  const { t } = useLingui();
  const steps = createMemo(() =>
    props.lesson.filter((step) => Boolean(step.challenge) === props.challenge)
  );
  const nextId = () =>
    props.room.watching()
      ? undefined
      : nextIncompleteStep(props.lesson, props.room)?.id;
  const doneInGroup = createMemo(() =>
    props.room.watching()
      ? 0
      : steps().filter((step) => props.room.completed(step.id)).length
  );
  const items = createMemo((): ProgressionListItem[] =>
    steps().map((step) => {
      const number = props.lesson.indexOf(step) + 1;
      const done = !props.room.watching() && props.room.completed(step.id);
      const current = !done && step.id === nextId();
      return {
        key: step.id,
        number,
        title: step.title(),
        description: step.objective(),
        state: done ? 'done' : current ? 'current' : 'upcoming',
        badge: done ? t`Completed` : current ? t`Up next` : undefined,
        onPress: props.room.watching()
          ? undefined
          : () => props.room.choose(step.id),
        dataSet: { testid: `practice-lesson-${number}` },
      };
    })
  );
  return (
    <Show when={steps().length > 0}>
      <ProgressionSteps
        title={props.challenge ? t`Skill checks` : t`Guided lessons`}
        summary={
          props.room.watching()
            ? undefined
            : t`${doneInGroup()} / ${steps().length}`
        }
        items={items()}
      />
    </Show>
  );
}

function courseSegments(
  lesson: GameLesson,
  room: Classroom,
  activeId: string | undefined
): ProgressSegmentState[] {
  return lesson.map((step) =>
    room.completed(step.id) ? 'done' : step.id === activeId ? 'current' : 'open'
  );
}

function CourseContinue(props: { lesson: GameLesson; room: Classroom }) {
  const { t } = useLingui();
  const count = () => completedCount(props.lesson, props.room);
  const next = () => nextIncompleteStep(props.lesson, props.room);
  const complete = () =>
    props.lesson.length > 0 && count() === props.lesson.length;
  const segments = createMemo(() =>
    courseSegments(props.lesson, props.room, next()?.id)
  );
  return (
    <Task complete={complete()} dataSet={{ testid: 'practice-standing' }}>
      <Section purpose="item">
        <Show when={complete()}>
          <Subject subject="victory" use="preview" />
        </Show>
        <Section purpose="overview">
          <Show when={complete()}>
            <Heading purpose="topic">
              <Trans>Course complete!</Trans>
            </Heading>
          </Show>
          <Progress
            scope="sequence"
            state={complete() ? 'completed' : 'active'}
            name={t`Course progress`}
            fraction={count() / Math.max(1, props.lesson.length)}
            segments={segments()}
          />
        </Section>
      </Section>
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
            scope="step"
            task="play"
            label={
              count() === 0 ? t`Start course` : t`Continue: ${step().title()}`
            }
            run={() => props.room.choose(step().id)}
            dataSet={{ testid: 'practice-continue' }}
          />
        )}
      </Show>
    </Task>
  );
}

function CourseBody(props: { lesson: GameLesson; room: Classroom }) {
  return (
    <>
      <Show when={props.room.watching()}>
        <Section purpose="heading">
          <Audience subject="lesson" />
          <Narrative purpose="annotation">
            <Trans>The host leads the classroom for this space.</Trans>
          </Narrative>
        </Section>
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
    <Activity
      purpose="catalogue"
      route="game-how-to-play"
      title={<Trans>{props.title} classroom</Trans>}
      description={
        props.room.watching()
          ? t`Watching the host choose a lesson`
          : ready()
            ? t`${count()} of ${props.lesson.length} lessons complete`
            : undefined
      }
      dataSet={{ testid: 'game-how-to-play' }}
    >
      <Show
        when={ready()}
        fallback={<Loading scope="page" caption={t`Loading course progress`} />}
      >
        <CourseBody lesson={props.lesson} room={props.room} />
      </Show>
    </Activity>
  );
}
