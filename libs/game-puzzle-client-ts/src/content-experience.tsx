import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { ContentWatchAttr } from '@libs/game-puzzle-shared-ts/content-trail-selection';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  CONTENT_PLACES,
  type ContentSection,
  type ContentSubject,
  contentStageOf,
  decodeContentTrail,
  encodeContentTrail,
  openContentSubject,
} from '@libs/puzzle-draft-client-ts/content-places';
import {
  type ContentGame,
  ContentGameProvider,
  ContentPlaceProvider,
} from '@libs/puzzle-draft-client-ts/game-context';
import { ContentLibraryProvider } from '@libs/puzzle-draft-client-ts/library-context';
import type { PuzzleContentClient } from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import { useContentPages } from '@libs/puzzle-draft-client-ts/use-content-pages';
import {
  useHasSpaceRoomSession,
  useSpaceRoomSessionId,
} from '@libs/spaces-client-ts/space-room-context';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@libs/spaces-client-ts/spaces-nav-context';
import { useSpaceAccess } from '@libs/spaces-client-ts/use-space-can';
import { useSpaceRoomSelector } from '@libs/spaces-client-ts/use-space-room-selector';
import { RoomPuzzleStage } from '@pkgs/game-ui-client-ts/game-activity';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useScreenPlace } from '@pkgs/turn-game-client-ts/use-screen-place';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { useConfirmNavigation } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useNavigationState } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { ContentAttemptScreen } from './content-attempt-screen';
import {
  SpectatedContentAttemptScreen,
  SpectatedContentWaitingView,
  useClearContentAttemptOnLeave,
} from './content-attempt-watch';
import { ContentAuthorScreen } from './content-author-screen';
import { ContentConnectionStatus } from './content-connection-status';
import { dailyPackChoice } from './content-daily-puzzle';
import { ContentEditionScreen } from './content-edition-screen';
import { ContentLibraryScreen } from './content-library-screen';
import {
  contentPreloadPlan,
  contentSubscriptionPlan,
} from './content-subscription-plan';
import { isTransientConnectionError } from './content-sync-error';
import { LinkedDailyPuzzle, useLinkedDailyDay } from './linked-daily-puzzle';
import type { RoomPuzzlePack } from './puzzle-content-client';
import { usePuzzleExit } from './puzzle-exit';
import { useContentAttempts } from './use-content-attempts';
import {
  useContentLibrary,
  usePlatformPacksReady,
} from './use-content-library';
import { useContentPlanSubscriptions } from './use-content-subscriptions';
import { useContentTrailState } from './use-content-trail-state';
import { useUtcToday } from './use-daily-results';

function ContentScreen(props: {
  subject: ContentSubject;
  room: RoomPuzzlePack | undefined;
  onRoom: () => void;
}): JSX.Element {
  const builder = () =>
    props.subject.kind === 'builder' ? props.subject : null;
  const edition = () =>
    props.subject.kind === 'edition' ? props.subject : null;
  const attempt = () =>
    props.subject.kind === 'attempt' ? props.subject : null;
  return (
    <Switch
      fallback={
        <ContentLibraryScreen room={props.room} onRoom={props.onRoom} />
      }
    >
      <Match when={builder()?.documentId} keyed>
        {(id) => <ContentAuthorScreen documentId={id} />}
      </Match>
      <Match when={edition()?.revisionId} keyed>
        {(id) => (
          <ContentEditionScreen
            revisionId={id}
            packRevisionId={edition()?.packRevisionId ?? null}
          />
        )}
      </Match>
      <Match when={attempt()?.attemptId} keyed>
        {(id) => <ContentAttemptScreen attemptId={id} />}
      </Match>
    </Switch>
  );
}

function ContentBack(props: {
  onPress: () => void;
  atLibrary: boolean;
}): JSX.Element {
  const choices = useGameChoicesName();
  return (
    <DefineBackButton
      onPress={props.onPress}
      label={props.atLibrary ? choices() : undefined}
    />
  );
}

function useAttemptExit(
  subject: Accessor<ContentSubject>,
  section: Accessor<ContentSection>,
  play: ReturnType<typeof useContentAttempts>
) {
  return usePuzzleExit(
    createMemo(() => {
      const item = subject();
      if (section() !== 'play' || item.kind !== 'attempt') return null;
      const attempt = play
        .library()
        .attempts.find((row) => row.id === item.attemptId);
      const complete =
        !attempt ||
        play
          .library()
          .completions.some(
            (row) =>
              row.attempt_id === attempt.id &&
              row.position_id === attempt.current_position_id
          );
      return { id: item.attemptId, complete };
    })
  );
}

function useContentNavigation(
  gameId: Accessor<string>,
  section: Accessor<ContentSection>,
  play: ReturnType<typeof useContentAttempts>,
  onBack: () => void
) {
  const trailState = useContentTrailState(gameId);
  const trail = createMemo(() =>
    decodeContentTrail(section(), trailState.value())
  );
  const setTrail = (next: readonly ContentSubject[]): void =>
    trailState.set(encodeContentTrail(section(), next));
  const subject = createMemo(
    (): ContentSubject => trail().at(-1) ?? { kind: 'library' }
  );
  const nav = useScreenPlace(
    CONTENT_PLACES,
    () => contentStageOf(subject(), section()),
    useNavigationState('puzzle-place')
  );
  const confirm = useConfirmNavigation();
  const exit = useAttemptExit(subject, section, play);
  const show = (next: readonly ContentSubject[]): void =>
    confirm(() => {
      setTrail(next);
      nav.home();
    });
  const open = (next: ContentSubject): void => {
    const go = () => show(openContentSubject(trail(), next));
    if (next.kind === 'attempt') go();
    else exit.request(go);
  };
  const back = (): void => {
    if (nav.back()) return;
    const current = trail();
    if (current.length <= 1) onBack();
    else exit.request(() => show(current.slice(0, -1)));
  };
  return {
    subject,
    place: nav.place,
    openPlace: nav.open,
    open,
    back,
    Dialog: exit.Dialog,
  };
}

type ContentNavigation = ReturnType<typeof useContentNavigation>;

type ContentExperienceProps = {
  gameId: string;
  title: string;
  content: PuzzleContent;
  client: PuzzleContentClient;
  /** Which of the game's puzzle choices this is: play, build, or history. */
  section: ContentSection;
  onOpenPacks?: (() => void) | undefined;
  onBack: () => void;
};

function contentGameValue(
  props: ContentExperienceProps,
  nav: Pick<ContentNavigation, 'open' | 'back'>
): ContentGame {
  const catalog = createMemo(() =>
    createPuzzleContentCatalog([
      { id: props.gameId, puzzleContent: props.content },
    ])
  );
  return {
    get id() {
      return props.gameId;
    },
    get title() {
      return props.title;
    },
    get content() {
      return props.content;
    },
    get client() {
      return props.client;
    },
    get catalog() {
      return catalog();
    },
    get section() {
      return props.section;
    },
    open: nav.open,
    back: nav.back,
    openPacks: () => {
      if (props.section !== 'play' && props.onOpenPacks !== undefined)
        props.onOpenPacks();
      else nav.open({ kind: 'library' });
    },
  };
}

function useContentStart(input: {
  readonly gameId: Accessor<string>;
  readonly game: Accessor<PuzzleContent>;
  readonly linkedDay: Accessor<number | null>;
  readonly content: ReturnType<typeof useContentLibrary>;
  readonly play: ReturnType<typeof useContentAttempts>;
  readonly pages: ReturnType<typeof useContentPages>;
  readonly subject: Accessor<ContentSubject>;
}) {
  const { gameId, content, play, pages, subject } = input;
  const engine = useSyncEngine();
  const today = useUtcToday();
  const dailyEditionIds = createMemo(() =>
    [today(), input.linkedDay()].flatMap((day) => {
      if (day === null) return [];
      const choice = dailyPackChoice(
        content.library(),
        gameId(),
        input.game(),
        day
      );
      return choice?.item.revisionId ?? [];
    })
  );
  const selection = () => ({
    gameId: gameId(),
    subject: subject(),
    content: content.library(),
    play: play.library(),
    pages,
    dailyEditionIds: dailyEditionIds(),
  });
  const ready = useContentPlanSubscriptions(
    () => contentSubscriptionPlan(selection()),
    () => contentPreloadPlan(selection())
  );
  const packsReady = usePlatformPacksReady(gameId, ready, content.library);
  const syncError = (): string | null => {
    const error = engine.status().lastError;
    return isTransientConnectionError(error) ? null : error;
  };
  const started = createMemo<boolean>(
    (was) =>
      was === true ||
      ready() ||
      content.library().documents.length > 0 ||
      play.library().attempts.length > 0 ||
      !engine.status().online ||
      syncError() !== null
  );
  const fetching = () =>
    !packsReady() && engine.status().online && syncError() === null;
  return { started, fetching };
}

function useExperienceState(props: ContentExperienceProps) {
  const content = useContentLibrary(
    () => props.gameId,
    () => props.content
  );
  const trailState = useContentTrailState(() => props.gameId);
  const openAttemptId = createMemo(() => {
    const subject = decodeContentTrail(props.section, trailState.value()).at(
      -1
    );
    return subject?.kind === 'attempt' ? subject.attemptId : null;
  });
  const play = useContentAttempts(() => props.gameId, openAttemptId);
  const nav = useContentNavigation(
    () => props.gameId,
    () => props.section,
    play,
    () => props.onBack()
  );
  const pages = useContentPages(content.library, play.library, nav.subject);
  const linkedDay = useLinkedDailyDay();
  const { started, fetching } = useContentStart({
    gameId: () => props.gameId,
    game: () => props.content,
    linkedDay,
    content,
    play,
    pages,
    subject: nav.subject,
  });
  return { content, play, nav, pages, linkedDay, started, fetching };
}

function EditableContentExperience(props: ContentExperienceProps): JSX.Element {
  const { content, play, nav, pages, linkedDay, started, fetching } =
    useExperienceState(props);
  const game = contentGameValue(props, nav);
  const rooms = useRoomNavigation(props, nav.subject, nav.back);
  const { room, current, openRoom, back } = rooms;
  useClearContentAttemptOnLeave(
    () => props.gameId,
    () => !current() && nav.subject().kind === 'attempt'
  );
  return (
    <ContentGameProvider value={game}>
      <nav.Dialog />
      <rooms.Dialog />
      <ContentLibraryProvider
        value={{
          content: content.library,
          play: play.library,
          isLoading: () => content.isLoading() || play.isLoading(),
          isFetching: fetching,
          pages,
        }}
      >
        <ContentPlaceProvider value={{ place: nav.place, open: nav.openPlace }}>
          <ContentBack
            onPress={back}
            atLibrary={!current() && nav.subject().kind === 'library'}
          />
          <Show when={props.section === 'play'}>
            <LinkedDailyPuzzle day={linkedDay()} />
          </Show>
          <ContentConnectionStatus>
            <Show
              when={started() && !content.isLoading() && !play.isLoading()}
              fallback={<Loading scope="page" />}
            >
              <Show
                when={current()}
                keyed
                fallback={
                  <ContentScreen
                    room={room()}
                    onRoom={openRoom}
                    subject={nav.subject()}
                  />
                }
              >
                {(pack) => <RoomPuzzleStage pack={pack} gameId={game.id} />}
              </Show>
            </Show>
          </ContentConnectionStatus>
        </ContentPlaceProvider>
      </ContentLibraryProvider>
    </ContentGameProvider>
  );
}

function SpectatedContentExperience(
  props: ContentExperienceProps
): JSX.Element {
  const watched = useSpaceRoomSelector(ContentWatchAttr.active.from);
  const activeWatched = createMemo(() => {
    const attempt = watched();
    return attempt !== null && attempt.game === props.gameId ? attempt : null;
  });
  const rooms = useRoomNavigation(
    props,
    () => ({ kind: 'library' }),
    () => props.onBack(),
    false
  );
  const { room, current, openRoom, back } = rooms;
  const game = contentGameValue(props, {
    open: () => undefined,
    back,
  });
  return (
    <ContentGameProvider value={game}>
      <rooms.Dialog />
      <ContentBack onPress={back} atLibrary={!current()} />
      <Show
        when={current()}
        keyed
        fallback={
          <Show
            when={activeWatched()}
            keyed
            fallback={
              <SpectatedContentWaitingView
                gameId={props.gameId}
                section={props.section}
                room={room()?.occupied ? room() : undefined}
                onRoom={openRoom}
              />
            }
          >
            {(attempt) => <SpectatedContentAttemptScreen attempt={attempt} />}
          </Show>
        }
      >
        {(pack) => <RoomPuzzleStage pack={pack} gameId={props.gameId} />}
      </Show>
    </ContentGameProvider>
  );
}

function SpaceContentExperience(props: ContentExperienceProps): JSX.Element {
  const spaceId = useSpaceRoomSessionId();
  const access = useSpaceAccess(() => spaceId() ?? '');
  const session = useSpaceSessionStatus();
  const leads = access.can(PERMISSION.spacesLeadPuzzle);
  return (
    <Show when={access.roleKnown()} fallback={<Loading scope="page" />}>
      <Show
        when={leads() && !session?.following}
        fallback={
          <SpectatedContentExperience
            gameId={props.gameId}
            title={props.title}
            content={props.content}
            client={props.client}
            section={props.section}
            onOpenPacks={props.onOpenPacks}
            onBack={props.onBack}
          />
        }
      >
        <EditableContentExperience
          gameId={props.gameId}
          title={props.title}
          content={props.content}
          client={props.client}
          section={props.section}
          onOpenPacks={props.onOpenPacks}
          onBack={props.onBack}
        />
      </Show>
    </Show>
  );
}

/** One shared content experience for both independent and turn-based games. */
export function ContentExperience(props: ContentExperienceProps): JSX.Element {
  const inSpace = useHasSpaceRoomSession();
  return (
    <Show
      when={inSpace}
      fallback={
        <EditableContentExperience
          gameId={props.gameId}
          title={props.title}
          content={props.content}
          client={props.client}
          section={props.section}
          onOpenPacks={props.onOpenPacks}
          onBack={props.onBack}
        />
      }
    >
      <SpaceContentExperience
        gameId={props.gameId}
        title={props.title}
        content={props.content}
        client={props.client}
        section={props.section}
        onOpenPacks={props.onOpenPacks}
        onBack={props.onBack}
      />
    </Show>
  );
}

function useRoomVisit(
  room: Accessor<RoomPuzzlePack | undefined>,
  subject: Accessor<ContentSubject>
) {
  const [visiting, setVisiting] = createSignal<boolean | undefined>(undefined);
  createEffect(
    () => room()?.occupied ?? false,
    (occupied) => {
      if (!occupied) setVisiting(undefined);
    }
  );
  const current = () =>
    subject().kind === 'library' && (visiting() ?? room()?.occupied)
      ? room()
      : undefined;
  return { current, setVisiting };
}

function useRoomNavigation(
  props: ContentExperienceProps,
  subject: Accessor<ContentSubject>,
  onLeave: () => void,
  takeSeatOnOpen = true
) {
  const identity = useMyId();
  const inSpace = useHasSpaceRoomSession();
  const engine = useSyncEngine();
  const room = createMemo(() =>
    inSpace && props.section === 'play'
      ? props.client.useRoomPack?.(identity)
      : undefined
  );
  const { current, setVisiting } = useRoomVisit(room, subject);
  const openRoom = () => {
    const active = room();
    if (!active) return;
    setVisiting(true);
    if (takeSeatOnOpen && active.seat < 0 && !active.disabled) active.take();
  };
  const exit = usePuzzleExit(
    createMemo(() => {
      const active = current();
      return active
        ? {
            id: String(active.selected),
            complete: active.seat < 0 || active.complete,
          }
        : null;
    })
  );
  const back = () => {
    const active = current();
    if (!active) {
      onLeave();
      return;
    }
    exit.request(() => {
      setVisiting(false);
      if (active.seat >= 0 && !active.disabled) active.leave();
    });
  };
  return {
    room: () => (engine.status().online ? room() : undefined),
    Dialog: exit.Dialog,
    current,
    openRoom,
    back,
  };
}
