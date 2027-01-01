import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { PuzzlePacks } from '@platform/turn-game-shared/game-puzzle-packs';
import { createPuzzlePacksCatalog } from '@platform/turn-game-shared/game-puzzle-packs-catalog';
import { useConfirmNavigation } from '@platform/ui-semantic-client/semantic-action';
import { useNavigationState } from '@platform/ui-semantic-client/semantic-navigation';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { useServerNeed } from '@product/app-env-client/server-need';
import { useMyId } from '@product/auth-client/use-current-user';
import { ContentWatchAttr } from '@product/game-puzzle-shared/content-trail-selection';
import { RoomPuzzleStage } from '@product/game-ui-client/game-activity';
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
import type { PuzzlePacksClient } from '@product/puzzle-draft-client/puzzle-packs-client';
import { PuzzlePacksLibraryProvider } from '@product/puzzle-draft-client/puzzle-packs-library-context';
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
import { useScreenPlace } from '@product/turn-game-client/use-screen-place';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
} from 'solid-js';
import { ContentAuthorScreen } from './content-author-screen';
import { ContentConnectionStatus } from './content-connection-status';
import { useDailyArchive } from './daily-archive-visit';
import { LinkedDailyPuzzle, useLinkedDailyDay } from './linked-daily-puzzle';
import { PuzzlePackAttemptScreen } from './puzzle-pack-attempt-screen';
import {
  SpectatedContentWaitingView,
  SpectatedPuzzlePackAttemptScreen,
  useClearContentAttemptOnLeave,
} from './puzzle-pack-attempt-watch';
import { ContentEditionScreen } from './puzzle-pack-edition-screen';
import type { RoomPuzzlePack } from './puzzle-packs-client';
import { PuzzlePacksLibraryScreen } from './puzzle-packs-library-screen';
import { useContentStart } from './use-content-start';
import { useContentTrailState } from './use-content-trail-state';
import { useContentAttempts } from './use-puzzle-pack-attempts';
import { usePuzzlePacksLibrary } from './use-puzzle-packs-library';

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
        <PuzzlePacksLibraryScreen room={props.room} onRoom={props.onRoom} />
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
        {(id) => <PuzzlePackAttemptScreen attemptId={id} />}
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
  const archive = useDailyArchive();
  const show = (next: readonly ContentSubject[]): void =>
    confirm(() => {
      setTrail(next);
      nav.home();
    });
  const open = (next: ContentSubject): void =>
    show(openContentSubject(trail(), next));
  const back = (): void => {
    if (nav.back()) return;
    if (section() === 'daily' && archive?.back(gameId())) return;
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

type PuzzlePacksExperienceProps = {
  gameId: string;
  title: string;
  content: PuzzlePacks;
  client: PuzzlePacksClient;
  /** The menu choice owns the trail back from a puzzle. */
  section: ContentSection;
  onOpenPacks?: (() => void) | undefined;
  onBack: () => void;
};

function contentGameValue(
  props: PuzzlePacksExperienceProps,
  nav: Pick<ContentNavigation, 'open' | 'back'>
): ContentGame {
  const catalog = createMemo(() =>
    createPuzzlePacksCatalog([{ id: props.gameId, puzzlePacks: props.content }])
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

function useExperienceState(props: PuzzlePacksExperienceProps) {
  const content = usePuzzlePacksLibrary(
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
    get dailyOnly() {
      return props.section === 'daily';
    },
    content,
    play,
    pages,
    subject: nav.subject,
  });
  return { content, play, nav, pages, linkedDay, started, fetching };
}

function EditablePuzzlePacksExperience(
  props: PuzzlePacksExperienceProps
): JSX.Element {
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
      <PuzzlePacksLibraryProvider
        value={{
          content: content.library,
          play: play.library,
          isLoading: () => content.isLoading() || play.isLoading(),
          isFetching: fetching,
          packsStored: content.packsStored,
          pages,
        }}
      >
        <ContentPlaceProvider value={{ place: nav.place, open: nav.openPlace }}>
          <ContentBack
            onPress={back}
            atLibrary={!current() && nav.subject().kind === 'library'}
          />
          <ContentConnectionStatus>
            <Switch fallback={<Loading scope="page" />}>
              <Match when={props.section === 'daily' && linkedDay()} keyed>
                {(day) => <LinkedDailyPuzzle day={day} />}
              </Match>
              <Match
                when={started() && !content.isLoading() && !play.isLoading()}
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
              </Match>
            </Switch>
          </ContentConnectionStatus>
        </ContentPlaceProvider>
      </PuzzlePacksLibraryProvider>
    </ContentGameProvider>
  );
}

function SpectatedPuzzlePacksExperience(
  props: PuzzlePacksExperienceProps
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
            {(attempt) => (
              <SpectatedPuzzlePackAttemptScreen attempt={attempt} />
            )}
          </Show>
        }
      >
        {(pack) => <RoomPuzzleStage pack={pack} gameId={props.gameId} />}
      </Show>
    </ContentGameProvider>
  );
}

function SpacePuzzlePacksExperience(
  props: PuzzlePacksExperienceProps
): JSX.Element {
  const spaceId = useSpaceRoomSessionId();
  const access = useSpaceAccess(() => spaceId() ?? '');
  const leads = access.can(PERMISSION.spacesLeadPuzzle);
  return (
    <Show when={access.roleKnown()} fallback={<Loading scope="page" />}>
      <Show
        when={leads()}
        fallback={
          <SpectatedPuzzlePacksExperience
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
        <EditablePuzzlePacksExperience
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
export function PuzzlePacksExperience(
  props: PuzzlePacksExperienceProps
): JSX.Element {
  const inSpace = useHasSpaceRoomSession();
  return (
    <Show
      when={inSpace}
      fallback={
        <EditablePuzzlePacksExperience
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
      <SpacePuzzlePacksExperience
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
  createSteadyEffect(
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
  props: PuzzlePacksExperienceProps,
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
  useServerNeed('play-together', () => current() !== undefined);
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
