import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import {
  Choice,
  type ProgressionListItem,
  ProgressionSteps,
} from '@platform/ui-semantic-client/semantic-selection';
import {
  Activity,
  Progress,
  type ProgressSegmentState,
} from '@platform/ui-semantic-client/semantic-session';
import {
  Empty,
  Loading,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import { Audience } from '@product/game-ui-client/game-activity';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import type { Classroom } from './classroom';
import { CourseSettings } from './course-settings';
import type { GameLesson, LessonStep } from './lesson';
import {
  completedSkill,
  type LessonFilter,
  matchingLessonIds,
  nextIncompleteStep,
} from './navigation';

function progressReady(room: Classroom): boolean {
  return room.watching() || room.ready?.() !== false;
}

function completedCount(lesson: GameLesson, room: Classroom): number {
  return lesson.filter((step) => room.completed(step.id)).length;
}

type LessonGroupProps = {
  lesson: GameLesson;
  room: Classroom;
  challenge: boolean;
  matches: ReadonlySet<string>;
};

function LessonGroup(props: LessonGroupProps) {
  const { t } = useLingui();
  const steps = createMemo(() =>
    props.lesson
      .map((step, index) => ({ step, number: index + 1 }))
      .filter(({ step }) => Boolean(step.challenge) === props.challenge)
  );
  const nextId = createMemo(() =>
    props.room.watching()
      ? undefined
      : nextIncompleteStep(props.lesson, props.room)?.id
  );
  const badge = (id: string, done: boolean, current: boolean) => {
    if (!done) return current ? t`Up next` : undefined;
    const status = props.challenge ? props.room.reviewStatus?.(id) : undefined;
    if (status === 'assisted') return t`Review again`;
    return status === 'clean' ? t`Solved unaided` : undefined;
  };
  const items = createMemo((): ProgressionListItem[] =>
    steps().map(({ step, number }) => {
      const done = !props.room.watching() && props.room.completed(step.id);
      const current = !done && step.id === nextId();
      return {
        key: step.id,
        number,
        title: step.title(),
        description: step.objective(),
        state: done ? 'done' : current ? 'current' : 'upcoming',
        stateName: done ? t`Completed` : undefined,
        badge: badge(step.id, done, current),
        onPress: props.room.watching()
          ? undefined
          : () => props.room.choose(step.id),
        dataSet: { testid: `practice-lesson-${number}` },
      };
    })
  );
  const doneInGroup = createMemo(
    () => items().filter((item) => item.state === 'done').length
  );
  const visible = createMemo(() =>
    items().filter((item) => props.matches.has(item.key))
  );
  return (
    <Show when={visible().length > 0}>
      <ProgressionSteps
        title={props.challenge ? t`Skill checks` : t`Guided lessons`}
        summary={
          props.room.watching()
            ? undefined
            : t`${doneInGroup()} / ${steps().length}`
        }
        items={visible()}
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

function CourseStanding(props: {
  lesson: GameLesson;
  room: Classroom;
  count: number;
  complete: boolean;
  nextId: string | undefined;
}) {
  const { t } = useLingui();
  const segments = createMemo(() =>
    courseSegments(props.lesson, props.room, props.nextId)
  );
  return (
    <Section purpose="item">
      <Show when={props.complete}>
        <Subject subject="victory" use="preview" />
      </Show>
      <Section purpose="overview">
        <Show
          when={props.complete}
          fallback={
            <Narrative
              purpose="annotation"
              dataSet={{ testid: 'practice-progress-count' }}
            >
              {t`${props.count} of ${props.lesson.length} lessons complete`}
            </Narrative>
          }
        >
          <Heading purpose="topic">
            <Trans>Course complete!</Trans>
          </Heading>
        </Show>
        <Progress
          scope="sequence"
          state={props.complete ? 'completed' : 'active'}
          name={t`Course progress`}
          fraction={props.count / Math.max(1, props.lesson.length)}
          segments={segments()}
        />
      </Section>
    </Section>
  );
}

function CourseContinue(props: { lesson: GameLesson; room: Classroom }) {
  const { t } = useLingui();
  const count = () => completedCount(props.lesson, props.room);
  const next = () => nextIncompleteStep(props.lesson, props.room);
  const complete = () =>
    props.lesson.length > 0 && count() === props.lesson.length;
  return (
    <Task complete={complete()} dataSet={{ testid: 'practice-standing' }}>
      <CourseStanding
        lesson={props.lesson}
        room={props.room}
        count={count()}
        complete={complete()}
        nextId={next()?.id}
      />
      <Show
        when={next()}
        fallback={
          <Narrative
            purpose="annotation"
            dataSet={{ testid: 'practice-course-complete' }}
          >
            <Trans>
              You finished all {props.lesson.length} lessons. Choose any lesson
              below to practice again.
            </Trans>
          </Narrative>
        }
      >
        {(step) => (
          <Action
            purpose="primary"
            scope="task"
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

function SkillCheckReview(props: {
  lesson: readonly LessonStep[];
  room: Classroom;
}) {
  const { t } = useLingui();
  const remaining = createMemo(() =>
    props.lesson.filter(
      (step) => completedSkill(step, props.room) === 'assisted'
    )
  );
  return (
    <Show when={remaining()[0]}>
      {(first) => (
        <Section purpose="request">
          <Narrative purpose="annotation">
            <Plural
              value={remaining().length}
              one="# skill check to review on this device."
              other="# skill checks to review on this device."
            />{' '}
            <Trans>Try again without hints or mistakes.</Trans>
          </Narrative>
          <Action
            scope="choice"
            purpose="alternative"
            task="restart"
            label={t`Retry ${first().title()}`}
            run={() => props.room.choose(first().id)}
            dataSet={{ testid: 'practice-review' }}
          />
        </Section>
      )}
    </Show>
  );
}

function NoMatches(props: { reset: () => void }) {
  const { t } = useLingui();
  return (
    <Empty
      scope="section"
      subject="search"
      announce
      title={t`No matching lessons or skill checks`}
      body={t`Try a different title or clear the filters.`}
      action={{ label: t`Show all lessons`, onClick: props.reset }}
    />
  );
}

function useLessonFilters(props: { lesson: GameLesson; room: Classroom }) {
  const { t } = useLingui();
  const [selected, setFilter] = createSignal<LessonFilter>('all');
  const options = createMemo(() => {
    const choices: { key: LessonFilter; label: string }[] = [
      { key: 'all', label: t`All` },
    ];
    if (props.room.watching()) return choices;
    const done = completedCount(props.lesson, props.room);
    if (done > 0 && done < props.lesson.length)
      choices.push({ key: 'unfinished', label: t`Unfinished` });
    const results = new Set(
      props.lesson.map((step) => completedSkill(step, props.room))
    );
    if (results.has('assisted'))
      choices.push({ key: 'assisted', label: t`Needs review` });
    if (results.has('clean'))
      choices.push({ key: 'clean', label: t`Solved unaided` });
    return choices;
  });
  const current = () =>
    options().some((item) => item.key === selected()) ? selected() : 'all';
  return { options, current, setFilter };
}

function useLessonSearch(props: { lesson: GameLesson; room: Classroom }) {
  const [finding, setFinding] = createSignal(false);
  const [query, setQuery] = createSignal('');
  const { options, current, setFilter } = useLessonFilters(props);
  const reset = () => {
    setQuery('');
    setFilter('all');
  };
  const matches = createMemo(() =>
    matchingLessonIds(
      props.lesson,
      props.room,
      props.room.watching() ? '' : query(),
      current()
    )
  );
  const toggle = () => {
    if (finding()) reset();
    setFinding(!finding());
  };
  return {
    finding,
    toggle,
    query,
    setQuery,
    options,
    current,
    setFilter,
    reset,
    matches,
  };
}

function LessonSearch(props: { search: ReturnType<typeof useLessonSearch> }) {
  const { t } = useLingui();
  return (
    <>
      <Action
        scope="item"
        purpose="support"
        label={props.search.finding() ? t`Close search` : t`Find a lesson`}
        run={props.search.toggle}
        dataSet={{ testid: 'practice-find' }}
      />
      <Show when={props.search.finding()}>
        <Field
          meaning="search"
          name="lesson-search"
          accessibleName={t`Search lessons and skill checks`}
          placeholder={t`Search by title`}
          value={props.search.query()}
          onEdit={props.search.setQuery}
          dataSet={{ testid: 'practice-search', sensitive: 'true' }}
        />
        <Show when={props.search.options().length > 1}>
          <Choice<LessonFilter>
            purpose="classification"
            accessibleName={t`Show lessons by progress`}
            options={props.search.options()}
            value={props.search.current()}
            change={props.search.setFilter}
          />
        </Show>
      </Show>
    </>
  );
}

function LessonList(props: { lesson: GameLesson; room: Classroom }) {
  const search = useLessonSearch(props);
  const { matches, reset } = search;
  return (
    <>
      <Show when={!props.room.watching()}>
        <LessonSearch search={search} />
        <SkillCheckReview
          lesson={props.lesson.filter((step) => matches().has(step.id))}
          room={props.room}
        />
      </Show>
      <Show when={matches().size === 0}>
        <NoMatches reset={reset} />
      </Show>
      <LessonGroup
        lesson={props.lesson}
        room={props.room}
        challenge={false}
        matches={matches()}
      />
      <LessonGroup
        lesson={props.lesson}
        room={props.room}
        challenge={true}
        matches={matches()}
      />
    </>
  );
}

function CourseBody(props: { lesson: GameLesson; room: Classroom }) {
  return (
    <>
      <Show when={props.room.watching()}>
        <Section purpose="heading">
          <Audience subject="lesson" />
          <Narrative purpose="annotation">
            <Trans>
              The host chooses the lesson for everyone in this space.
            </Trans>
          </Narrative>
        </Section>
      </Show>
      <Show when={!props.room.watching()}>
        <CourseContinue lesson={props.lesson} room={props.room} />
      </Show>
      <LessonList lesson={props.lesson} room={props.room} />
    </>
  );
}

function CourseSettingsButton(props: {
  readonly visible: boolean;
  readonly onOpen: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.visible}>
      <Action
        scope="item"
        purpose="support"
        task="preferences"
        label={t`Settings`}
        name={t`Course settings`}
        opens="dialog"
        run={props.onOpen}
        dataSet={{ testid: 'practice-settings' }}
      />
    </Show>
  );
}

export function Syllabus(props: {
  title: string;
  summary?: JSX.Element | undefined;
  lesson: GameLesson;
  gameControl?: JSX.Element | undefined;
  room: Classroom;
}) {
  const { t } = useLingui();
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const ready = () => progressReady(props.room);
  const canOpenSettings = () =>
    !props.room.watching() && ready() && props.room.reset !== undefined;
  const hasGamePicker = () => props.gameControl !== undefined;
  return (
    <>
      <Activity
        purpose="catalogue"
        route="game-how-to-play"
        title={
          hasGamePicker() ? (
            <Trans>How to play</Trans>
          ) : (
            <Trans>How to play {props.title}</Trans>
          )
        }
        description={hasGamePicker() ? undefined : props.summary}
        actions={
          <CourseSettingsButton
            visible={canOpenSettings()}
            onOpen={() => setSettingsOpen(true)}
          />
        }
        dataSet={{ testid: 'game-how-to-play' }}
      >
        {props.gameControl}
        <Show when={hasGamePicker() ? props.summary : undefined}>
          {(summary) => <Narrative purpose="annotation">{summary()}</Narrative>}
        </Show>
        <Show
          when={ready()}
          fallback={
            <Loading scope="page" caption={t`Loading course progress`} />
          }
        >
          <CourseBody lesson={props.lesson} room={props.room} />
        </Show>
      </Activity>
      <Show when={canOpenSettings()}>
        <CourseSettings
          title={props.title}
          lesson={props.lesson}
          room={props.room}
          open={settingsOpen()}
          onClose={() => setSettingsOpen(false)}
        />
      </Show>
    </>
  );
}
