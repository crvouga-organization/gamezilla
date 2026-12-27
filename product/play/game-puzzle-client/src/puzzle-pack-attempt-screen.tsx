import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { useMyId } from '@product/auth-client/use-current-user';
import { easyDifficulty } from '@product/game-companion-shared/practice-voice';
import { attemptHistoryActions } from '@product/game-puzzle-shared/attempt-history';
import { projectAttemptHistory } from '@product/game-puzzle-shared/attempt-library';
import {
  type AttemptHistory,
  type ContentAttempt,
  decodeAttemptHistory,
} from '@product/game-puzzle-shared/attempt-types';
import type {
  ContentDraft,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import { useContentText } from '@product/moderation-client/use-content-text';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { contentPlaceOf } from '@product/puzzle-draft-client/content-places';
import {
  useContentGame,
  useContentPlace,
} from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import { useHasSpaceRoomSession } from '@product/spaces-client/space-room-context';
import type { JSX } from '@solidjs/web';
import { createMemo, dynamicComponent, Show } from 'solid-js';
import { useAttemptBookmarks } from './attempt-bookmarks';
import {
  ContentKeptPositions,
  ContentPositionConfirm,
  useContentPositionChoice,
} from './content-kept-positions';
import { AttemptReport } from './content-report';
import { isTransientConnectionError } from './content-sync-error';
import { PuzzlePackAttemptControls } from './puzzle-pack-attempt-controls';
import { attemptFigures } from './puzzle-pack-attempt-figures';
import { usePuzzlePackAttemptHint } from './puzzle-pack-attempt-hint';
import {
  DailyPuzzleDone,
  PuzzlePackAttemptNext,
  PuzzlePackAttemptNextButton,
} from './puzzle-pack-attempt-next';
import {
  PuzzlePackAttemptReplay,
  PuzzlePackAttemptRestartConfirm,
  usePuzzlePackAttemptRestart,
} from './puzzle-pack-attempt-restart';
import {
  attemptMoveTarget,
  readable,
  summaryOf,
  useAttemptPack,
} from './puzzle-pack-attempt-standing';
import { contentAttemptStatus } from './puzzle-pack-attempt-status';
import { usePublishActiveContentAttempt } from './puzzle-pack-attempt-watch';
import { puzzlePackPlayContext } from './puzzle-pack-play-context';
import {
  type PuzzlePackAttemptStatus,
  PuzzlePackStageScreenView,
} from './puzzle-pack-stage-screen-view';
import { useAttemptResult } from './use-attempt-result';
import { useContentAttemptChange } from './use-puzzle-pack-attempt-change';
import {
  createPlayedAction,
  useContentAttemptCues,
} from './use-puzzle-pack-attempt-cues';
import { usePuzzlePathPreview } from './use-puzzle-path-preview';

type ShownPosition = {
  readonly positionId: string;
  readonly attemptId: string;
  readonly standing: ReturnType<typeof projectAttemptHistory>;
  readonly saved?: AttemptHistory | null;
  readonly read: boolean;
};

type AttemptSource = ContentDraft | ContentRevision;
type ActiveAttempt = { attempt: ContentAttempt; source: AttemptSource };

function hasSavedHistory(saved: string | undefined): saved is string {
  return saved !== undefined && saved !== '';
}

function useShownPosition(
  props: ActiveAttempt,
  writer: ReturnType<typeof useContentAttemptChange>
) {
  const game = useContentGame().content;
  const data = usePuzzlePacksLibraryState();
  const id = createMemo(() => props.attempt.id);
  const currentPosition = createMemo(() => props.attempt.current_position_id);
  const definition = createMemo(() => props.source.definition);
  const savedHistory = createMemo(() => {
    const attempt = props.attempt;
    return data
      .play()
      .positions.find(
        (entry) =>
          entry.id === attempt.current_position_id &&
          entry.attempt_id === attempt.id &&
          entry.owner_id === attempt.owner_id
      )?.history;
  });
  return createMemo<ShownPosition>((previous) => {
    const attemptId = id();
    const positionId = currentPosition();
    const expected = writer.expected();
    const saved = expected ? undefined : savedHistory();
    if (!expected && !hasSavedHistory(saved))
      return previous?.attemptId === attemptId
        ? { ...previous, saved: null }
        : { attemptId, positionId, read: false, standing: null };
    const history = expected?.history ?? decodeAttemptHistory(saved ?? '');
    const standing =
      history &&
      projectAttemptHistory({ history, definition: definition(), game });
    return {
      attemptId,
      positionId: expected?.positionId ?? positionId,
      read: true,
      standing,
      saved: expected ? null : history,
    };
  });
}

function useAttemptStanding(props: ActiveAttempt) {
  const game = useContentGame();
  const writer = useContentAttemptChange(
    () => props.attempt,
    () => props.source.definition
  );
  const rulesChanged = () =>
    props.attempt.rules_version !== game.content.rulesVersion;
  const unreadable = createMemo(() => !readable(game, props.source));
  const shown = useShownPosition(props, writer);
  const progress = () => shown().standing;
  const actions = createMemo(() => {
    const { saved, standing } = shown();
    return saved &&
      standing?.complete &&
      game.content.history === 'snapshots' &&
      !rulesChanged()
      ? attemptHistoryActions(saved)
      : undefined;
  });
  const figures = createMemo(() =>
    attemptFigures(game, props.source.definition, progress()?.state)
  );
  const moveTarget = createMemo(() =>
    attemptMoveTarget(game, props.source.definition, progress()?.state)
  );
  const attempt = () => props.attempt;
  const complete = () => progress()?.complete ?? false;
  return {
    writer,
    rulesChanged,
    unreadable,
    progress,
    actions,
    positionId: () => shown().positionId,
    read: () => shown().read,
    figures,
    moveTarget,
    pack: useAttemptPack(attempt, () => game.section !== 'daily' && complete()),
  };
}

function useAttemptPlay(
  props: ActiveAttempt,
  standing: ReturnType<typeof useAttemptStanding>
) {
  const game = useContentGame();
  const played = createPlayedAction();
  const prompt = useContentAttemptCues({
    shown: () => ({
      game: game.id,
      attemptId: props.attempt.id,
      definition: props.source.definition,
      read: standing.read(),
      state: standing.progress()?.state,
      complete: standing.progress()?.complete ?? false,
      packComplete: standing.pack().complete,
      easy: easyDifficulty(props.source.difficulty),
    }),
    played,
    cues: game.client.cues,
  });
  const play = (action: string, hint = false) => {
    played.note(action, hint);
    standing.writer.execute({
      kind: 'play',
      action,
      ...(hint ? { hint: true } : {}),
    });
  };
  const hint = usePuzzlePackAttemptHint({
    definition: () => props.source.definition,
    standing,
    play: (action) => play(action, true),
  });
  return { prompt, play, hint };
}

function AttemptSupport(props: {
  attempt: ContentAttempt;
  source: AttemptSource;
  state: string | undefined;
  actions: readonly string[] | undefined;
  disabled: boolean;
  onAction: (action: string) => void;
}): JSX.Element {
  const game = useContentGame();
  const Support = dynamicComponent(() => game.client.Support);
  return (
    <Show when={props.state}>
      {(state) => (
        <Support
          definition={props.source.definition}
          state={state()}
          actions={props.actions}
          disabled={props.disabled}
          onAction={props.onAction}
          context={puzzlePackPlayContext(props.attempt)}
        />
      )}
    </Show>
  );
}

function AttemptPlayer(props: {
  attempt: ContentAttempt;
  source: AttemptSource;
  positionId: string;
  state: string | undefined;
  disabled: boolean;
  onAction: (action: string) => void;
  onUndo?: (() => void) | undefined;
}): JSX.Element {
  const game = useContentGame();
  const hasSpace = useHasSpaceRoomSession();
  const pathPreview =
    hasSpace && game.client.livePathPreview
      ? usePuzzlePathPreview(() => ({
          attemptId: props.attempt.id,
          positionId: props.positionId,
        }))
      : undefined;
  const Player = dynamicComponent(() => game.client.Player);
  return (
    <Show when={props.state}>
      {(state) => (
        <Player
          definition={props.source.definition}
          state={state()}
          disabled={props.disabled}
          onAction={props.onAction}
          onUndo={props.onUndo}
          context={puzzlePackPlayContext(props.attempt)}
          pathPreview={pathPreview}
        />
      )}
    </Show>
  );
}

type AttemptSlotInput = ReturnType<typeof useAttemptStanding> & {
  readonly active: ActiveAttempt;
  readonly restart: ReturnType<typeof usePuzzlePackAttemptRestart>;
  readonly position: ReturnType<typeof useContentPositionChoice>;
  readonly play: (action: string) => void;
  readonly hint: ReturnType<typeof usePuzzlePackAttemptHint>;
};

function attemptUndo(input: AttemptSlotInput): (() => void) | undefined {
  return !input.rulesChanged() && input.progress()?.canUndo
    ? () => input.writer.execute({ kind: 'undo' })
    : undefined;
}

function attemptPlaySlots(input: AttemptSlotInput) {
  return {
    get player() {
      return (
        <AttemptPlayer
          attempt={input.active.attempt}
          positionId={input.positionId()}
          source={input.active.source}
          state={input.progress()?.state}
          disabled={input.rulesChanged()}
          onAction={input.play}
          onUndo={attemptUndo(input)}
        />
      );
    },
    get support() {
      return (
        <AttemptSupport
          attempt={input.active.attempt}
          source={input.active.source}
          state={input.progress()?.state}
          actions={input.actions()}
          disabled={input.rulesChanged()}
          onAction={input.play}
        />
      );
    },
    get wayOn() {
      return (
        <PuzzlePackAttemptNext
          attempt={input.active.attempt}
          pack={input.pack()}
        />
      );
    },
    get replay() {
      return <PuzzlePackAttemptReplay tools={input.restart} />;
    },
  };
}

function attemptControlSlots(input: AttemptSlotInput) {
  return {
    get controls() {
      return (
        <PuzzlePackAttemptControls
          writer={input.writer}
          restart={input.restart}
          progress={input.rulesChanged() ? null : input.progress()}
          unreadable={input.unreadable()}
          hint={input.hint}
          pack={input.pack()}
        />
      );
    },
    get keptPositions() {
      return (
        <ContentKeptPositions
          attempt={input.active.attempt}
          disabled={input.writer.pending()}
          onSelect={input.position.select}
        />
      );
    },
    get confirms() {
      return (
        <>
          <PuzzlePackAttemptRestartConfirm tools={input.restart} />
          <ContentPositionConfirm choice={input.position} />
        </>
      );
    },
  };
}

function useOwnedAttemptBookmarks(props: ActiveAttempt) {
  const owner = useMyId();
  const bookmarks = useAttemptBookmarks();
  return () => (props.attempt.owner_id === owner() ? bookmarks : undefined);
}

function AttemptBody(props: ActiveAttempt): JSX.Element {
  const bookmarks = useOwnedAttemptBookmarks(props);
  const game = useContentGame();
  const nav = useContentPlace();
  const restart = usePuzzlePackAttemptRestart(() => props.attempt);
  const position = useContentPositionChoice(() => props.attempt);
  const text = useContentText();
  const standing = useAttemptStanding(props);
  usePublishActiveContentAttempt(props, standing);
  const { prompt, play, hint } = useAttemptPlay(props, standing);
  const result = useAttemptResult(() => props.attempt, standing);
  const slots = { active: props, ...standing, restart, position, play, hint };
  const activity = attemptPlaySlots(slots);
  const decisions = attemptControlSlots(slots);
  return (
    <PuzzlePackStageScreenView
      status={standing.read() ? 'ready' : 'loading'}
      prompt={prompt()}
      place={contentPlaceOf('attempt', nav.place())}
      onOpen={nav.open}
      figures={standing.figures()}
      hintsUsed={standing.progress()?.hintsUsed}
      moveTarget={standing.moveTarget()}
      figuresPlacement={game.client.frame.figuresPlacement}
      attempt={summaryOf(props.attempt, props.source, text)}
      bookmarks={bookmarks()}
      pack={standing.pack().heading}
      playtest={props.attempt.mode === 'playtest'}
      saving={standing.writer.pending()}
      changeError={standing.writer.error()}
      complete={standing.progress()?.complete ?? false}
      packComplete={standing.pack().complete}
      solvedBefore={result.solvedBefore()}
      scorecard={result.scorecard()}
      daily={result.daily()}
      rulesChanged={standing.rulesChanged()}
      unopenable={standing.read() && standing.progress() === null}
      unreadable={standing.unreadable()}
      next={
        game.section === 'daily' ? (
          <DailyPuzzleDone />
        ) : standing.pack().next ? (
          <PuzzlePackAttemptNextButton item={standing.pack().next} />
        ) : undefined
      }
      player={activity.player}
      replay={activity.replay}
      support={activity.support}
      wayOn={game.section === 'daily' ? undefined : activity.wayOn}
      controls={decisions.controls}
      report={<AttemptReport attempt={props.attempt} />}
      keptPositions={decisions.keptPositions}
      confirms={decisions.confirms}
      onRetryChange={standing.writer.retry}
      onNextPack={game.openPacks}
      onReturnToLibrary={() => game.open({ kind: 'library' })}
    />
  );
}

function AttemptUnavailable(props: {
  attemptId: string;
  attempt: ContentAttempt | undefined;
  status: PuzzlePackAttemptStatus;
  denial: DenialView | undefined;
  game: ReturnType<typeof useContentGame>;
  nav: ReturnType<typeof useContentPlace>;
}): JSX.Element {
  const text = useContentText();
  return (
    <PuzzlePackStageScreenView
      status={props.status}
      denial={props.denial}
      place={contentPlaceOf('attempt', props.nav.place())}
      onOpen={props.nav.open}
      attempt={summaryOf(
        props.attempt ?? {
          id: props.attemptId,
          source_id: '',
          pack_revision_id: null,
        },
        undefined,
        text
      )}
      playtest={props.attempt?.mode === 'playtest'}
      saving={false}
      changeError={null}
      complete={false}
      rulesChanged={false}
      unopenable={false}
      onRetryChange={() => undefined}
      onReturnToLibrary={() => props.game.open({ kind: 'library' })}
    />
  );
}

function attemptSourceOf(
  data: ReturnType<typeof usePuzzlePacksLibraryState>,
  attempt: ContentAttempt | undefined
): AttemptSource | undefined {
  return attempt?.mode === 'playtest'
    ? data.content().drafts.find((entry) => entry.id === attempt.source_id)
    : data.content().revisions.find((entry) => entry.id === attempt?.source_id);
}

/** `PuzzlePackStageScreenView` wired to the attempt library and permissions. */
export function PuzzlePackAttemptScreen(props: {
  attemptId: string;
}): JSX.Element {
  const engine = useSyncEngine();
  const game = useContentGame();
  const nav = useContentPlace();
  const data = usePuzzlePacksLibraryState();
  const attempt = createMemo(() =>
    data.play().attempts.find((entry) => entry.id === props.attemptId)
  );
  const source = createMemo(() => attemptSourceOf(data, attempt()));
  const decision = useDecision(PERMISSION.puzzlesEditAttempt, () => ({
    puzzlePlayerId: attempt()?.owner_id ?? '',
  }));
  const denial = useDeniedView({
    get decision() {
      return attempt() === undefined ? null : decision();
    },
  });
  const bodyInput = createMemo(() => {
    const current = attempt();
    const played = source();
    if (denial() !== undefined) return null;
    return current === undefined || played === undefined
      ? null
      : { attempt: current, source: played };
  });
  const status = (): PuzzlePackAttemptStatus =>
    contentAttemptStatus({
      attemptOnDevice: attempt() !== undefined,
      sourceOnDevice: source() !== undefined,
      fetching: data.isFetching(),
      online: engine.status().online,
      connectionInterrupted: isTransientConnectionError(
        engine.status().lastError
      ),
    });
  return (
    <Show
      when={bodyInput()}
      fallback={
        <AttemptUnavailable
          attemptId={props.attemptId}
          attempt={attempt()}
          status={status()}
          denial={denial()}
          game={game}
          nav={nav}
        />
      }
    >
      {(input) => (
        <AttemptBody attempt={input().attempt} source={input().source} />
      )}
    </Show>
  );
}
