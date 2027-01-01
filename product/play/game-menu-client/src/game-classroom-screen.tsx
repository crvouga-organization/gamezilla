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
import type { GameClient } from './game-client';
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
  /** One line saying what the game is, shown over the list of lessons. */
  readonly summary?: JSX.Element | undefined;
  readonly lesson: GameLesson;
  readonly cues?: GameCues | undefined;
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
        label={!room.watching() && inLesson() ? t`Syllabus` : props.title}
      />
      <ClassroomView
        title={props.title}
        summary={props.summary}
        lesson={props.lesson}
        cues={props.cues}
        onCue={cuePort.play}
        onDone={props.onBack}
        room={room}
      />
    </>
  );
}

type Place = { readonly step: string | undefined };

function LessonPlace(props: {
  readonly game: GameClient;
  readonly lesson: GameLesson;
  readonly progress: ReturnType<typeof useMyLessonProgress>;
  readonly place: Place;
  readonly onPlace: (place: Place | null) => void;
}): JSX.Element {
  const { t } = useLingui();
  const cuePort = useGameCuePort();
  const Subtitle = dynamicComponent(() => props.game.subtitle);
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
        title={props.game.title}
        summary={<Subtitle />}
        gameId={props.game.shared.id}
        lesson={props.lesson}
        cues={props.game.puzzlePacks?.cues ?? props.game.presentation?.cues}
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

function CourseBesidePlay(props: {
  readonly game: GameClient;
  readonly lesson: GameLesson;
  readonly children: JSX.Element;
}): JSX.Element {
  const progress = useMyLessonProgress(() => props.game.shared.id);
  const [place, setPlace] = createSignal<Place | null>(null);
  const contextual = () => props.lesson.some((step) => step.suggest);
  const unfinished = () =>
    props.lesson.filter((step) => !progress.completed(step.id));
  const offer: LessonOffer = {
    learned: () =>
      contextual()
        ? unfinished().length === 0
        : props.lesson.some((step) => progress.completed(step.id)),
    ready: () => progress.ready?.() ?? true,
    open: (position) => {
      const pending = unfinished();
      const match =
        position === undefined
          ? undefined
          : pending.find((step) => step.suggest?.(position));
      const next = contextual() ? pending[0] : undefined;
      setPlace({ step: (match ?? next)?.id });
    },
  };
  return (
    <LessonOfferContext value={offer}>
      <Show
        when={place()}
        fallback={
          <PracticeBesidePlay
            gameId={props.game.shared.id}
            title={props.game.title}
            lesson={props.lesson}
            progress={progress}
            cues={props.game.presentation?.cues}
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
              game={props.game}
              lesson={props.lesson}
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
  readonly game: GameClient;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <Show when={props.game.lesson} keyed fallback={props.children}>
      {(lesson) => (
        <CourseBesidePlay game={props.game} lesson={lesson}>
          {props.children}
        </CourseBesidePlay>
      )}
    </Show>
  );
}
