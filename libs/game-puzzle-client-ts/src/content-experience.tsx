import { useMyId } from '@libs/auth-client-ts/use-current-user';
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
import { useGameLaunch } from '@libs/spaces-client-ts/game-setup-mode';
import { useHasSpaceRoomSession } from '@libs/spaces-client-ts/space-room-context';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@libs/spaces-client-ts/spaces-nav-context';
import { useModeVisit } from '@libs/spaces-client-ts/use-mode-visit';
import { RoomPuzzleStage } from '@pkgs/game-ui-client-ts/game-activity';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useScreenPlace } from '@pkgs/turn-game-client-ts/use-screen-place';
import type { PuzzleContent } from '@pkgs/turn-game-shared-ts/puzzle-content';
import { createPuzzleContentCatalog } from '@pkgs/turn-game-shared-ts/puzzle-content-catalog';
import { useConfirmNavigation } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useNavigationState } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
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
  untrack,
} from 'solid-js';
import { ContentAttemptScreen } from './content-attempt-screen';
import { ContentAuthorScreen } from './content-author-screen';
import { ContentConnectionStatus } from './content-connection-status';
import { ContentEditionScreen } from './content-edition-screen';
import { ContentLibraryScreen } from './content-library-screen';
import {
  contentPreloadPlan,
  contentSubscriptionPlan,
} from './content-subscription-plan';
import { isTransientConnectionError } from './content-sync-error';
import type { RoomPuzzlePack } from './puzzle-content-client';
import { usePuzzleExit } from './puzzle-exit';
import { useContentAttempts } from './use-content-attempts';
import {
  useContentLibrary,
  usePlatformPacksReady,
} from './use-content-library';
import { useContentSubscriptions } from './use-content-subscriptions';
import { useContentTrailState } from './use-content-trail-state';

function ContentScreen(props: {
  subject: ContentSubject;
  takeStart: () => boolean;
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
        <ContentLibraryScreen
          room={props.room}
          onRoom={props.onRoom}
          takeStart={props.takeStart}
        />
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
  const visit = useModeVisit();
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
    const go = () => {
      if (next.kind === 'library' || next.kind === 'edition') visit.showSetup();
      show(openContentSubject(trail(), next));
    };
    if (next.kind === 'attempt') go();
    else exit.request(go);
  };
  const back = (): void => {
    if (nav.back()) return;
    const current = trail();
    if (current.length <= 1) onBack();
    else
      exit.request((destination) => {
        if (destination === 'menu' && current.length === 2) {
          setTrail([]);
          onBack();
        } else show(current.slice(0, -1));
      });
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
  onOpenPacks?: () => void;
  onBack: () => void;
};

function contentGameValue(
  props: ContentExperienceProps,
  nav: ContentNavigation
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
  readonly content: ReturnType<typeof useContentLibrary>;
  readonly play: ReturnType<typeof useContentAttempts>;
  readonly pages: ReturnType<typeof useContentPages>;
  readonly subject: Accessor<ContentSubject>;
}) {
  const { gameId, content, play, pages, subject } = input;
  const engine = useSyncEngine();
  const selection = () => ({
    gameId: gameId(),
    subject: subject(),
    content: content.library(),
    play: play.library(),
    pages,
  });
  const ready = useContentSubscriptions(() =>
    contentSubscriptionPlan(selection())
  );
  useContentSubscriptions(() => contentPreloadPlan(selection()));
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
  const { started, fetching } = useContentStart({
    gameId: () => props.gameId,
    content,
    play,
    pages,
    subject: nav.subject,
  });
  return { content, play, nav, pages, started, fetching };
}

function usePuzzleLaunch(
  nav: ContentNavigation,
  rooms: ReturnType<typeof useRoomNavigation>
) {
  const { room, openRoom, current } = rooms;
  const launch = useGameLaunch('puzzle-library');
  const atLibrary = untrack(() => nav.subject().kind === 'library');
  if (atLibrary && launch === 'room') {
    createEffect(
      () => launch,
      () =>
        untrack(() => {
          if (room()) openRoom();
        })
    );
  }
  let requested = launch === 'play' && atLibrary && untrack(() => !current());
  const takeStart = () => {
    const launch = requested;
    requested = false;
    return launch;
  };
  return takeStart;
}

/** One shared content experience for both independent and turn-based games. */
export function ContentExperience(props: ContentExperienceProps): JSX.Element {
  const { content, play, nav, pages, started, fetching } =
    useExperienceState(props);
  const game = contentGameValue(props, nav);
  const rooms = useRoomNavigation(props, nav);
  const { room, current, openRoom, back } = rooms;
  const takeStart = usePuzzleLaunch(nav, rooms);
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
                    takeStart={takeStart}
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

function useRoomNavigation(
  props: ContentExperienceProps,
  nav: ContentNavigation
) {
  const identity = useMyId();
  const inSpace = useHasSpaceRoomSession();
  const engine = useSyncEngine();
  const room = createMemo(() =>
    inSpace && props.section === 'play'
      ? props.client.useRoomPack?.(identity)
      : undefined
  );
  const [visiting, setVisiting] = createSignal<boolean | undefined>(undefined);
  const current = () =>
    nav.subject().kind === 'library' && (visiting() ?? room()?.occupied)
      ? room()
      : undefined;
  const openRoom = () => {
    const active = room();
    if (!active) return;
    setVisiting(true);
    if (active.seat < 0 && !active.disabled) active.take();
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
      nav.back();
      return;
    }
    exit.request((destination) => {
      setVisiting(false);
      if (active.seat >= 0 && !active.disabled) active.leave();
      if (destination === 'menu') props.onBack();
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
