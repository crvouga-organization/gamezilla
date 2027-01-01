import { useLingui } from '@platform/lingui-solid-client/macro';
import type { GameCues } from '@platform/turn-game-shared/game-cue';
import { SearchWarmUpContext } from '@product/game-matchmaking-client/search-warm-up';
import type { ClassroomProgress } from '@product/how-to-play-client/classroom';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import {
  GameHowToPlayView,
  LessonPlayContext,
} from '@product/how-to-play-client/tour';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';

type Course = {
  readonly gameId: string;
  readonly title: string;
  readonly lesson: GameLesson;
  readonly progress: ClassroomProgress;
  readonly cues?: GameCues | undefined;
};

function SearchLesson(props: {
  readonly course: Course;
  readonly close: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const cues = useGameCuePort();
  const first = untrack(
    () =>
      props.course.lesson.find(
        (step) => !props.course.progress.completed(step.id)
      ) ??
      props.course.lesson.find((step) => step.challenge) ??
      props.course.lesson[0]
  );
  const [id, choose] = createSignal<string | undefined>(first.id);
  return (
    <LessonPlayContext value={{ resume: 'search', play: props.close }}>
      <DefineBackButton label={t`Search`} onPress={props.close} />
      <GameHowToPlayView
        title={
          id() ? t`${props.course.title} · Searching…` : props.course.title
        }
        summary={t`Your search continues. The match opens here as soon as it's ready.`}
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

export function SearchLessonProvider(
  props: Course & { readonly children: JSX.Element }
): JSX.Element {
  return (
    <SearchWarmUpContext
      value={{
        get gameId() {
          return props.gameId;
        },
        render: (close) => <SearchLesson course={props} close={close} />,
      }}
    >
      {props.children}
    </SearchWarmUpContext>
  );
}
