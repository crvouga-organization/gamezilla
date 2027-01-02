import { createSteadySignal } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import type { GameCues } from '@platform/turn-game-shared/game-cue';
import { useMyId } from '@product/auth-client/use-current-user';
import {
  completeGameLesson,
  type GameLessonCompletionRow,
  resetGameLessonProgress,
} from '@product/game-session-app-module-shared/lesson-completions';
import type {
  Classroom,
  ClassroomProgress,
} from '@product/how-to-play-client/classroom';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import {
  ClassroomView,
  GameHowToPlayView,
  LessonPlayContext,
} from '@product/how-to-play-client/tour';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  type LessonOffer,
  LessonOfferContext,
} from '@product/quick-play-client/lesson-offer-context';
import {
  GameSetupMode,
  SpaceGameSelect,
} from '@product/spaces-client/game-setup-mode';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import { useSpaceCan } from '@product/spaces-client/use-space-can';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from '@product/spaces-client/use-space-room-selector';
import {
  ChangeLesson,
  ChooseLesson,
  ClassroomBoard,
  type LessonChange,
} from '@product/spaces-shared/games';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  dynamicComponent,
  Show,
} from 'solid-js';
import type { LessonFacet } from './game-capabilities';
import { useLessonReview } from './lesson-review';
import { PracticeBesidePlay } from './practice-beside-play';

function removeId(prev: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!prev.has(id)) return prev;
  const next = new Set(prev);
  next.delete(id);
  return next;
}

function usePendingLessonIds(myId: Accessor<string>, gameId: Accessor<string>) {
  const learner = () => [gameId(), myId()];
  const [optimistic, setOptimistic] = createSteadySignal(
    learner,
    (): ReadonlySet<string> => new Set<string>()
  );
  const [failed, setFailed] = createSteadySignal(
    learner,
    (): ReadonlySet<string> => new Set<string>()
  );
  return {
    optimistic,
    failed,
    markOptimistic: (id: string) => {
      setOptimistic((prev) => new Set(prev).add(id));
      setFailed((prev) => removeId(prev, id));
    },
    markFailed: (id: string) => {
      setOptimistic((prev) => removeId(prev, id));
      setFailed((prev) => new Set(prev).add(id));
    },
    clearAll: () => {
      setOptimistic(new Set<string>());
      setFailed(new Set<string>());
    },
  };
}

export function useMyLessonProgress(
  gameId: Accessor<string>
): ClassroomProgress {
  const myId = useMyId();
  const review = useLessonReview(myId, gameId);
  const mutations = useMutationClient();
  const query = createQuery(
    () =>
      sql<GameLessonCompletionRow>`SELECT * FROM game_lesson_completions WHERE owner_id = ${myId()} AND game_id = ${gameId()} AND deleted_at IS NULL`
  );
  const pending = usePendingLessonIds(myId, gameId);
  const ready = () => !query.isLoading();
  const saved = createMemo(() =>
    ready()
      ? new Set(query.rows().map((row) => row.lesson_id))
      : new Set<string>()
  );
  let resetGeneration = 0;
  const finish = (lessonId: string): void => {
    const game = gameId();
    const actor = myId();
    const generation = resetGeneration;
    if (saved().has(lessonId)) return;
    const reportFailure = () => {
      if (
        generation !== resetGeneration ||
        game !== gameId() ||
        actor !== myId()
      )
        return;
      pending.markFailed(lessonId);
    };
    pending.markOptimistic(lessonId);
    void mutations
      .mutate(completeGameLesson, { game, lesson: lessonId })
      .then((result) => {
        if (!result.ok) reportFailure();
      })
      .catch(reportFailure);
  };
  const reset = async (): Promise<void> => {
    const game = gameId();
    const actor = myId();
    const result = await mutations.mutate(resetGameLessonProgress, { game });
    if (!result.ok) throw new Error('Could not reset lesson progress');
    resetGeneration += 1;
    await review.clearReviews();
    if (game === gameId() && actor === myId()) pending.clearAll();
  };
  return {
    completed: (id) => saved().has(id) || pending.optimistic().has(id),
    finish,
    reset,
    reviewStatus: review.reviewStatus,
    recordReview: review.recordReview,
    saveFailed: (id) => pending.failed().has(id),
    ready,
  };
}

function useSharedClassroom(props: {
  readonly gameId: string;
  readonly lesson: GameLesson;
}): Classroom {
  const spaceId = useSpaceRoomSessionId();
  const leads = useSpaceCan(
    () => spaceId() ?? '',
    PERMISSION.spacesLeadClassroom
  );
  const board = useSpaceRoomSelector(ClassroomBoard.from);
  const dispatch = useSpaceRoomDispatch();
  const progress = useMyLessonProgress(() => props.gameId);
  const watching = () => !leads();
  const choose = (lesson: string | null): void => {
    if (watching()) return;
    dispatch(
      ChooseLesson({
        game: props.gameId,
        lesson,
        run: board()?.run ?? null,
      })
    );
  };
  const change = (lessonChange: LessonChange): void => {
    if (watching()) return;
    const active = board();
    if (!active) return;
    dispatch(
      ChangeLesson({
        game: props.gameId,
        run: active.run,
        after: active.moves.length,
        change: lessonChange,
      })
    );
  };
  return {
    board,
    watching,
    choose,
    change,
    completed: progress.completed,
    reviewStatus: progress.reviewStatus,
    recordReview: (id, status) => {
      if (!watching()) progress.recordReview?.(id, status);
    },
    finish: (lessonId) => {
      if (!watching()) progress.finish(lessonId);
    },
    reset: () => (watching() ? undefined : progress.reset?.()),
    saveFailed: progress.saveFailed,
    ready: progress.ready,
  };
}

function lessonOpen(
  lesson: GameLesson,
  active: { readonly lesson: string } | null
): boolean {
  return active !== null && lesson.some((step) => step.id === active.lesson);
}

export function GameClassroomScreen(props: {
  readonly gameId: string;
  readonly title: string;
  readonly summary?: JSX.Element | undefined;
  readonly lesson: GameLesson;
  readonly cues?: GameCues | undefined;
  readonly gameControl?: JSX.Element | undefined;
  readonly onBack: () => void;
  readonly onBackFromBoard: (personal: boolean) => void;
}): JSX.Element {
  const { t } = useLingui();
  const cuePort = useGameCuePort();
  const room = useSharedClassroom(props);
  const inLesson = () => lessonOpen(props.lesson, room.board());
  return (
    <>
      <DefineBackButton
        onPress={() => {
          if (room.watching()) props.onBackFromBoard(true);
          else if (inLesson()) room.choose(null);
          else props.onBack();
        }}
        label={!room.watching() && inLesson() ? t`Syllabus` : undefined}
      />
      <ClassroomView
        title={props.title}
        summary={props.summary}
        lesson={props.lesson}
        cues={props.cues}
        gameControl={
          props.gameControl ?? (
            <>
              <SpaceGameSelect />
              <GameSetupMode />
            </>
          )
        }
        onCue={cuePort.play}
        onDone={props.onBack}
        room={room}
      />
    </>
  );
}

type Place = { readonly step: string | undefined };

function LessonPlace(props: {
  readonly gameId: string;
  readonly title: string;
  readonly facet: LessonFacet;
  readonly progress: ReturnType<typeof useMyLessonProgress>;
  readonly place: Place;
  readonly onPlace: (place: Place | null) => void;
}): JSX.Element {
  const { t } = useLingui();
  const cuePort = useGameCuePort();
  const Subtitle = dynamicComponent(() => props.facet.summary);
  const syllabus = () => props.onPlace({ step: undefined });
  return (
    <>
      <DefineBackButton
        onPress={() =>
          props.place.step === undefined ? props.onPlace(null) : syllabus()
        }
        label={props.place.step === undefined ? t`your game` : t`Syllabus`}
      />
      <GameHowToPlayView
        title={props.title}
        summary={<Subtitle />}
        gameId={props.gameId}
        lesson={props.facet.lesson}
        cues={props.facet.cues}
        onCue={cuePort.play}
        progress={props.progress}
        activeId={props.place.step}
        onOpen={(step) => props.onPlace({ step })}
        onSyllabus={syllabus}
        onDone={() => props.onPlace(null)}
      />
    </>
  );
}

function nextLessonStepId(
  lesson: GameLesson,
  progress: ReturnType<typeof useMyLessonProgress>,
  position: string | undefined
): string | undefined {
  const pending = lesson.filter((step) => !progress.completed(step.id));
  const match =
    position === undefined
      ? undefined
      : pending.find((step) => step.suggest?.(position));
  const contextual = lesson.some((step) => step.suggest);
  return (match ?? (contextual ? pending[0] : undefined))?.id;
}

function CourseBesidePlay(props: {
  readonly gameId: string;
  readonly title: string;
  readonly facet: LessonFacet;
  readonly children: JSX.Element;
}): JSX.Element {
  const progress = useMyLessonProgress(() => props.gameId);
  const [place, setPlace] = createSignal<Place | null>(null);
  const offer: LessonOffer = {
    learned: () => {
      const steps = props.facet.lesson;
      return steps.some((step) => step.suggest)
        ? steps.every((step) => progress.completed(step.id))
        : steps.some((step) => progress.completed(step.id));
    },
    ready: () => progress.ready?.() ?? true,
    open: (position) =>
      setPlace({
        step: nextLessonStepId(props.facet.lesson, progress, position),
      }),
  };
  return (
    <LessonOfferContext value={offer}>
      <Show
        when={place()}
        fallback={
          <PracticeBesidePlay
            gameId={props.gameId}
            title={props.title}
            lesson={props.facet.lesson}
            progress={progress}
            cues={props.facet.cues}
          >
            {props.children}
          </PracticeBesidePlay>
        }
      >
        {(shown) => (
          <LessonPlayContext
            value={{ resume: true, play: () => setPlace(null) }}
          >
            <LessonPlace
              gameId={props.gameId}
              title={props.title}
              facet={props.facet}
              progress={progress}
              place={shown()}
              onPlace={setPlace}
            />
          </LessonPlayContext>
        )}
      </Show>
    </LessonOfferContext>
  );
}

/**
 * Lets the board offer the game's lesson and return to the same game after
 * it. The board leaves this device's screen meanwhile, so nothing covers it
 * and the room keeps showing everyone else the game.
 */
export function LessonBesidePlay(props: {
  readonly gameId: string;
  readonly title: string;
  readonly facet: LessonFacet | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.facet} keyed fallback={props.children}>
      {(facet) => (
        <CourseBesidePlay
          gameId={props.gameId}
          title={props.title}
          facet={facet}
        >
          {props.children}
        </CourseBesidePlay>
      )}
    </Show>
  );
}
