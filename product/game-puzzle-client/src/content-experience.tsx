import { useMyId } from '@product/auth-client/use-current-user';
import { ContentWatchAttr } from '@product/game-puzzle-shared/content-trail-selection';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  CONTENT_PLACES,
  type ContentSection,
  type ContentSubject,
  contentStageOf,
  decodeContentTrail,
  encodeContentTrail,
  openContentSubject,
} from '@product/puzzle-draft-client/content-places';
import {
  type ContentGame,
  ContentGameProvider,
  ContentPlaceProvider,
} from '@product/puzzle-draft-client/game-context';
import { ContentLibraryProvider } from '@product/puzzle-draft-client/library-context';
import type { PuzzleContentClient } from '@product/puzzle-draft-client/puzzle-content-client';
import { useContentPages } from '@product/puzzle-draft-client/use-content-pages';
import {
  useHasSpaceRoomSession,
  useSpaceRoomSessionId,
} from '@product/spaces-client/space-room-context';
import {
  DefineBackButton,
  useGameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import { useSpaceAccess } from '@product/spaces-client/use-space-can';
import { useSpaceRoomSelector } from '@product/spaces-client/use-space-room-selector';
import { RoomPuzzleStage } from '@platform/game-ui-client/game-activity';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useScreenPlace } from '@platform/turn-game-client/use-screen-place';
import type { PuzzleContent } from '@platform/turn-game-shared/puzzle-content';
import { createPuzzleContentCatalog } from '@platform/turn-game-shared/puzzle-content-catalog';
import { useConfirmNavigation } from '@platform/ui-semantic-client/semantic-action';
import { useNavigationState } from '@platform/ui-semantic-client/semantic-navigation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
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
import { ContentEditionScreen } from './content-edition-screen';
import { ContentLibraryScreen } from './content-library-screen';
import { LinkedDailyPuzzle, useLinkedDailyDay } from './linked-daily-puzzle';
import type { RoomPuzzlePack } from './puzzle-content-client';
import { useContentAttempts } from './use-content-attempts';
import { useContentLibrary } from './use-content-library';
import { useContentStart } from './use-content-start';
import { useContentTrailState } from './use-content-trail-state';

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

function useContentNavigation(
  gameId: Accessor<string>,
  section: Accessor<ContentSection>,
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
  const show = (next: readonly ContentSubject[]): void =>
    confirm(() => {
      setTrail(next);
      nav.home();
    });
  const open = (next: ContentSubject): void =>
    show(openContentSubject(trail(), next));
  const back = (): void => {
    if (nav.back()) return;
    const current = trail();
    if (current.length <= 1) onBack();
    else show(current.slice(0, -1));
  };
  return {
    subject,
    place: nav.place,
    openPlace: nav.open,
    open,
    back,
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
          <Show when={props.section === 'play' && linkedDay() !== null}>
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
  const back = () => {
    const active = current();
    if (!active) {
      onLeave();
      return;
    }
    setVisiting(false);
    if (active.seat >= 0 && !active.disabled) active.leave();
  };
  return {
    room: () => (engine.status().online ? room() : undefined),
    current,
    openRoom,
    back,
  };
}
