import { createSteadySignal } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { GameCues } from '@platform/turn-game-shared/game-cue';
import { useContinuation } from '@platform/ui-semantic-client/semantic-action';
import { SearchWarmUpContext } from '@product/game-matchmaking-client/search-warm-up';
import type { ClassroomProgress } from '@product/how-to-play-client/classroom';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import {
  GameHowToPlayView,
  LessonPlayContext,
  ResultPracticeContext,
} from '@product/how-to-play-client/tour';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { children, createMemo, createSignal, Show, untrack } from 'solid-js';

type Course = {
  readonly gameId: string;
  readonly title: string;
  readonly lesson: GameLesson;
  readonly progress: ClassroomProgress;
  readonly cues?: GameCues | undefined;
};

function warmUp(course: Course): string {
  const first =
    course.lesson.find((step) => !course.progress.completed(step.id)) ??
    course.lesson.find((step) => step.challenge) ??
    course.lesson[0];
  return first.id;
}

function SideLesson(props: {
  readonly course: Course;
  readonly source: 'search' | 'result';
  readonly first: string;
  readonly close: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const cues = useGameCuePort();
  const [id, choose] = createSignal<string | undefined>(
    untrack(() => props.first)
  );
  const searching = () => props.source === 'search';
  return (
    <LessonPlayContext value={{ resume: props.source, play: props.close }}>
      <DefineBackButton
        label={searching() ? t`Search` : t`Results`}
        onPress={props.close}
      />
      <GameHowToPlayView
        title={
          searching() && id()
            ? t`${props.course.title} · Searching…`
            : props.course.title
        }
        summary={
          searching()
            ? t`Your search continues. The match opens here as soon as it's ready.`
            : undefined
        }
        gameId={props.course.gameId}
        lesson={props.course.lesson}
        cues={props.course.cues}
        onCue={cues.play}
        progress={props.course.progress}
        activeId={id()}
        onOpen={choose}
        onSyllabus={() => choose(undefined)}
        onDone={props.close}
      />
    </LessonPlayContext>
  );
}

function ResultLesson(props: {
  readonly course: Course;
  readonly step: string | null;
  readonly close: () => void;
  readonly children: JSX.Element;
}): JSX.Element {
  const result = children(() => props.children);
  const table = createMemo(() => {
    const mounted = result();
    return props.step === null ? mounted : null;
  });
  return (
    <>
      {table()}
      <Show when={props.step} keyed>
        {(id) => (
          <SideLesson
            source="result"
            course={props.course}
            first={id}
            close={props.close}
          />
        )}
      </Show>
    </>
  );
}

/** The queue owns when a warm-up ends. A completed board can name a drill to repeat. */
export function PracticeBesidePlay(
  props: Course & { readonly children: JSX.Element }
): JSX.Element {
  const [step, choose] = createSteadySignal(
    () => props.gameId,
    (): string | null => null
  );
  const continuation = useContinuation();
  const close = () => {
    choose(null);
    continuation.resume();
  };
  const offers = (id: string) => props.lesson.some((item) => item.id === id);
  return (
    <SearchWarmUpContext
      value={{
        get gameId() {
          return props.gameId;
        },
        render: (done) => (
          <SideLesson
            source="search"
            course={props}
            first={warmUp(props)}
            close={done}
          />
        ),
      }}
    >
      <ResultPracticeContext value={{ offers, open: choose, continuation }}>
        <ResultLesson course={props} step={step()} close={close}>
          {props.children}
        </ResultLesson>
      </ResultPracticeContext>
    </SearchWarmUpContext>
  );
}
