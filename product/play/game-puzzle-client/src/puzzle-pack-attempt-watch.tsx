import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { Empty } from '@platform/ui-semantic-client/semantic-state';
import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import {
  ClearContentAttempt,
  ContentWatchAttr,
  PublishContentAttempt,
  type WatchedContentAttempt,
} from '@product/game-puzzle-shared/content-trail-selection';
import type {
  ContentDraft,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import { useContentText } from '@product/moderation-client/use-content-text';
import type { ContentSection } from '@product/puzzle-draft-client/content-places';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { useHasSpaceRoomSession } from '@product/spaces-client/space-room-context';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
  useSpaceRoomStatusField,
} from '@product/spaces-client/use-space-room-selector';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  dynamicComponent,
  Match,
  onCleanup,
  Switch,
  untrack,
} from 'solid-js';
import { attemptFigures } from './puzzle-pack-attempt-figures';
import {
  type AttemptPack,
  attemptMoveTarget,
  summaryOf,
} from './puzzle-pack-attempt-standing';
import { PuzzlePackStageScreenView } from './puzzle-pack-stage-screen-view';
import type { RoomPuzzlePack } from './puzzle-packs-client';
import { useIsPuzzleDriver } from './use-puzzle-space-role';

type PublishInput = {
  readonly attempt: Accessor<ContentAttempt>;
  readonly source: Accessor<ContentDraft | ContentRevision>;
  readonly positionId: Accessor<string>;
  readonly state: Accessor<string | undefined>;
  readonly complete: Accessor<boolean>;
  readonly hintsUsed: Accessor<number>;
  readonly pack: Accessor<AttemptPack>;
  readonly readable: Accessor<boolean>;
  readonly rulesChanged: Accessor<boolean>;
};

function buildWatchedAttempt(
  gameId: string,
  input: PublishInput,
  text: ReturnType<typeof useContentText>
): WatchedContentAttempt | null {
  if (!input.readable() || input.rulesChanged()) return null;
  const state = input.state();
  if (state === undefined) return null;
  const attempt = input.attempt();
  const source = input.source();
  const summary = summaryOf(attempt, source, text);
  const pack = input.pack();
  return {
    game: gameId,
    attemptId: attempt.id,
    sourceId: attempt.source_id,
    packRevisionId: attempt.pack_revision_id,
    positionId: input.positionId(),
    definition: source.definition,
    state,
    title: summary.title,
    difficulty: summary.difficulty,
    description: summary.description,
    complete: input.complete(),
    packComplete: pack.complete,
    playtest: attempt.mode === 'playtest',
    hintsUsed: input.hintsUsed(),
    pack: pack.heading,
  };
}

function usePublishContentAttempt(input: PublishInput): void {
  if (!useHasSpaceRoomSession()) return;
  const game = useContentGame();
  const text = useContentText();
  const isDriver = useIsPuzzleDriver();
  const dispatch = useSpaceRoomDispatch();
  const synced = useSpaceRoomStatusField('isSynced');
  const snapshot = createMemo(() => buildWatchedAttempt(game.id, input, text));
  let last: WatchedContentAttempt | null = null;
  createEffect(
    () => ({
      driver: isDriver(),
      synced: synced(),
      attempt: snapshot(),
    }),
    ({ driver, synced: isSynced, attempt }, prev) => {
      if (!driver || attempt === null) {
        if (!driver) last = null;
        return;
      }
      const resynced =
        prev !== undefined &&
        ((!prev.synced && isSynced) || (!prev.driver && driver));
      if (!resynced && ContentWatchAttr.same(last, attempt)) return;
      last = attempt;
      untrack(() => dispatch(PublishContentAttempt({ attempt })));
    }
  );
}

export function useClearContentAttemptOnLeave(
  gameId: Accessor<string>,
  onAttempt: Accessor<boolean>
): void {
  if (!useHasSpaceRoomSession()) return;
  const isDriver = useIsPuzzleDriver();
  const dispatch = useSpaceRoomDispatch();
  const active = useSpaceRoomSelector(ContentWatchAttr.active.from);
  const clearIfActive = (): void => {
    const id = untrack(gameId);
    if (untrack(isDriver) && untrack(active)?.game === id) {
      dispatch(ClearContentAttempt({ game: id }));
    }
  };
  createEffect(
    () => isDriver() && !onAttempt() && active()?.game === gameId(),
    (shouldClear) => {
      if (shouldClear) untrack(clearIfActive);
    }
  );
  onCleanup(clearIfActive);
}

/** Read-only view for a guest spectating the host's live puzzle-pack attempt. */
export function SpectatedPuzzlePackAttemptScreen(props: {
  readonly attempt: WatchedContentAttempt;
}): JSX.Element {
  const game = useContentGame();
  const Player = dynamicComponent(() => game.client.Player);
  const figures = createMemo(() =>
    attemptFigures(game, props.attempt.definition, props.attempt.state)
  );
  const moveTarget = createMemo(() =>
    attemptMoveTarget(game, props.attempt.definition, props.attempt.state)
  );
  const context = createMemo(() => ({
    kind: props.attempt.playtest
      ? ('playtest' as const)
      : props.attempt.packRevisionId !== null
        ? ('pack' as const)
        : ('standalone' as const),
    shellOffersWayOn: true,
  }));
  return (
    <PuzzlePackStageScreenView
      status="ready"
      spectating
      place={{ screen: 'attempt' }}
      onOpen={() => undefined}
      figures={figures()}
      hintsUsed={props.attempt.hintsUsed}
      moveTarget={moveTarget()}
      figuresPlacement={game.client.frame.figuresPlacement}
      attempt={{
        id: props.attempt.attemptId,
        sourceId: props.attempt.sourceId,
        packRevisionId: props.attempt.packRevisionId,
        title: props.attempt.title,
        difficulty: props.attempt.difficulty,
        description: props.attempt.description,
      }}
      pack={props.attempt.pack}
      playtest={props.attempt.playtest}
      saving={false}
      changeError={null}
      complete={props.attempt.complete}
      packComplete={props.attempt.packComplete}
      rulesChanged={false}
      unopenable={false}
      player={
        <Player
          definition={props.attempt.definition}
          state={props.attempt.state}
          disabled
          readOnly
          onAction={() => undefined}
          context={context()}
        />
      }
      onRetryChange={() => undefined}
      onReturnToLibrary={() => undefined}
    />
  );
}

type PublishStanding = {
  readonly positionId: Accessor<string>;
  readonly progress: Accessor<{
    readonly state: string;
    readonly complete: boolean;
    readonly hintsUsed?: number | undefined;
  } | null>;
  readonly pack: Accessor<AttemptPack>;
  readonly unreadable: Accessor<boolean>;
  readonly rulesChanged: Accessor<boolean>;
};

export function usePublishActiveContentAttempt(
  active: {
    readonly attempt: ContentAttempt;
    readonly source: ContentDraft | ContentRevision;
  },
  standing: PublishStanding
): void {
  usePublishContentAttempt({
    attempt: () => active.attempt,
    source: () => active.source,
    positionId: standing.positionId,
    state: () => standing.progress()?.state,
    complete: () => standing.progress()?.complete ?? false,
    hintsUsed: () => standing.progress()?.hintsUsed ?? 0,
    pack: standing.pack,
    readable: () => !standing.unreadable(),
    rulesChanged: standing.rulesChanged,
  });
}

function WaitingBody(props: { readonly section: ContentSection }): JSX.Element {
  return (
    <Switch fallback={<Trans>The host hasn't started a puzzle yet.</Trans>}>
      <Match when={props.section === 'build'}>
        <Trans>The host is working in the puzzle builder.</Trans>
      </Match>
      <Match when={props.section === 'history'}>
        <Trans>The host is viewing puzzle history.</Trans>
      </Match>
    </Switch>
  );
}

function WaitingTitle(props: {
  readonly section: ContentSection;
}): JSX.Element {
  const modeLabel = usePuzzleModeLabel();
  return (
    <Switch fallback={modeLabel('puzzle-packs')}>
      <Match when={props.section === 'daily'}>
        <Trans>Daily Puzzle</Trans>
      </Match>
      <Match when={props.section === 'build'}>
        <Trans>Build puzzles</Trans>
      </Match>
      <Match when={props.section === 'history'}>
        <Trans>History and stats</Trans>
      </Match>
    </Switch>
  );
}

/** Waiting screen for a space guest before the host starts a puzzle. */
export function SpectatedContentWaitingView(props: {
  readonly gameId: string;
  readonly section: ContentSection;
  readonly room?: RoomPuzzlePack | undefined;
  readonly onRoom?: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const route = () =>
    props.section === 'build'
      ? 'puzzle-packs-home-creations'
      : props.section === 'history'
        ? 'puzzle-packs-home-history'
        : props.section === 'daily'
          ? 'puzzle-packs-home-daily'
          : 'puzzle-packs-home-packs';
  return (
    <Activity
      purpose={props.section === 'play' ? 'catalogue' : 'records'}
      route={route()}
      title={<WaitingTitle section={props.section} />}
      recordId={`puzzle-library:${props.gameId}:${props.section}`}
      dataSet={{ testid: 'content-waiting-for-host' }}
    >
      <Empty
        scope="page"
        subject="time-control"
        title={<Trans>Waiting for the host</Trans>}
        body={<WaitingBody section={props.section} />}
        action={
          props.room !== undefined && props.onRoom !== undefined
            ? {
                label: t`Watch ${props.room.title}`,
                onClick: props.onRoom,
              }
            : undefined
        }
        dataSet={{ testid: 'content-puzzle-waiting-for-host' }}
      />
    </Activity>
  );
}
