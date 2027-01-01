import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { useClipboard } from '@platform/device-client/solid';
import { Restriction } from '@platform/ui-semantic-client/semantic-state';
import { useMyId } from '@product/auth-client/use-current-user';
import { GameListVisit } from '@product/game-ui-client/return-to-game';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import {
  DefineBackButton,
  DefineSpaceTitle,
  useGameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import { useSpaceDecision } from '@product/spaces-client/use-space-decision';
import { useSpacePeople } from '@product/spaces-client/use-space-people';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  dynamicComponent,
  Show,
  untrack,
} from 'solid-js';
import { browsePly } from './browse-ply';
import {
  createHistoryControls,
  GameHistoryScreenView,
} from './game-history-screen-view';
import { recordOutcome } from './game-record-label';
import {
  type GameReplayPlayer,
  GameReplayScreenView,
  type GameReplayScreenViewProps,
} from './game-replay-screen-view';
import { finalBalance } from './history-clock';
import { explorePosition } from './history-explorer';
import { DownloadGames, useHistoryFiles } from './history-file-controls';
import { useHistoryMode } from './history-mode';
import { HistoryPractice } from './history-practice';
import { historyPublicLog, playedThrough } from './history-public-log';
import { LIVE_PEOPLE } from './live-people';
import { replayNotation } from './replay-notation';
import { useReplayPace } from './replay-pace';
import { ReplayProfiles } from './replay-profiles';
import { retryLines } from './retry-lines';
import { TournamentHome } from './tournament-home';
import {
  type ReviewedGame,
  useCompanionReading,
} from './use-companion-reading';
import { useCompanionReview } from './use-companion-review';
import { type GameHistoryRecord, useGameRecords } from './use-game-records';
import { useHistoryNames } from './use-history-names';
import { historyPlayer, useHistoryRows } from './use-history-rows';
import {
  countOutcomes,
  historySearchNeedsNames,
  useHistoryEffectiveQuery,
} from './use-history-search';
import { useReplayMoves } from './use-replay-moves';
import { WeeklyRoute } from './weekly-route';
import type { WeeklyView } from './weekly-standings-view';

type GamePresentationAt = ReturnType<ReturnType<typeof useGamePresentation>>;

function reviewPosition(record: GameHistoryRecord, ply: number): string {
  if (ply === 0) return record.moves[0]?.before ?? record.position;
  return present(record.moves[ply - 1], 'props.record.moves[ply() - 1]').after;
}

function reviewPlayers(
  record: GameHistoryRecord,
  game: GamePresentationAt,
  myId: string,
  names: ReadonlyMap<string, string>
): readonly GameReplayPlayer[] {
  return record.participants.map((participant) => ({
    ...historyPlayer(participant),
    remainingMs: finalBalance(record, participant.remainingMs),
    plainName: participant.bot
      ? t`Bot`
      : participant.local
        ? t`Player on this device`
        : names.get(participant.person) || game.sideLabel(participant.side),
    sideLabel: game.sideLabel(participant.side),
    participant: { gameId: game.id, side: participant.side },
    winner:
      record.result === 'won' && record.winners.includes(participant.side),
    you: participant.person !== '' && participant.person === myId,
  }));
}

function RecordBoard(props: {
  readonly record: GameHistoryRecord;
  readonly review: ReturnType<typeof useRecordReview>;
}): JSX.Element {
  const presentation = useGamePresentation();
  const game = createMemo(() => presentation(props.review.position()));
  const moves = createMemo(() => historyPublicLog(props.record));
  const Board = dynamicComponent(() => game().Board);
  return (
    <Board
      onBrowse={
        game().directBoard
          ? browsePly(
              props.review.ply(),
              props.record.moves.length,
              props.review.companion.seek
            )
          : undefined
      }
      position={props.review.position()}
      suggested={props.review.companion.pointed(props.review.ply())}
      completedReplay={
        props.record.result !== 'aborted' &&
        props.review.ply() === props.record.moves.length &&
        props.review.position() === props.record.position
      }
      playedMoves={playedThrough(moves(), props.review.ply())}
      replayMoves={moves()}
      replay
      seats={props.record.participants.map((participant, index) => ({
        side: participant.side,
        name: props.review.players()[index]?.plainName,
      }))}
      privateChoices={props.record.privateChoices}
      lastAction={props.record.moves[props.review.ply() - 1]?.action ?? null}
      orientation={props.review.side()}
      interactive={false}
      sound={false}
      syncKey={0}
      onAction={() => {}}
      testId="game-history-board"
      setup={props.record.setup}
      hand={props.record.hand}
      committed={[]}
      commitment={null}
    />
  );
}

function reviewedOutcome(
  outcome: ReturnType<typeof recordOutcome>
): ReviewedGame['outcome'] {
  if (outcome === 'draw') return 'drawn';
  return outcome === 'cancelled' ? null : outcome;
}

function useRecordCompanion(
  record: () => GameHistoryRecord,
  shown: {
    readonly game: () => GamePresentationAt;
    readonly myId: () => string;
    readonly seek: (ply: number) => void;
  }
) {
  const reading = useCompanionReading(() => ({
    id: record().id,
    ...(record().fromFile ? {} : { owner: shown.myId() }),
    position: record().position,
    moves: record().moves,
    privateHand: record().hand,
    viewer:
      record().participants.find(({ person }) => person === shown.myId())
        ?.side ?? null,
    outcome: reviewedOutcome(recordOutcome(record(), shown.myId())),
  }));
  const sides = createMemo(() =>
    record().participants.map(({ side, person }) => ({
      side,
      name: person === shown.myId() ? t`You` : shown.game().sideLabel(side),
      you: person === shown.myId(),
    }))
  );
  return useCompanionReview(reading, () => record().id, sides, shown.seek);
}

type RecordReviewProps = {
  explore:
    | ((id: string, ply: number) => GameReplayScreenViewProps['onExplore'])
    | undefined;
  bookmark: GameReplayScreenViewProps['bookmark'];
  backLabel?: string | undefined;
  initialPly: number | undefined;
  record: GameHistoryRecord;
  onBack: () => void;
};
function useRecordReview(props: RecordReviewProps) {
  const [studying, setStudying] = createSignal(false);
  const [ply, setPly] = createSignal(
    untrack(() => props.initialPly ?? props.record.moves.length)
  );
  const presentation = useGamePresentation();
  const replayMoves = useReplayMoves();
  const myId = useMyId();
  const game = createMemo(() => presentation(props.record.position));
  const side = () =>
    props.record.participants.find(
      (participant) => participant.person === myId()
    )?.side ?? 'white';
  const position = createMemo(() => reviewPosition(props.record, ply()));
  const people = useSpacePeople(() =>
    props.record.participants.map((p) => p.person).filter(Boolean)
  );
  const players = createMemo((): readonly GameReplayPlayer[] =>
    reviewPlayers(
      props.record,
      game(),
      myId(),
      new Map(people().map((p) => [p.id, p.name]))
    )
  );
  const scored = createMemo(() =>
    props.record.participants.some(
      ({ side }) =>
        game().frame.seats.stat(props.record.position, side) !== null
    )
  );
  const replay = createMemo(() => replayMoves(props.record));
  const companion = useRecordCompanion(() => props.record, {
    game,
    myId,
    seek: setPly,
  });
  return {
    pace: useReplayPace(myId, () => game().id),
    clipboard: useClipboard(),
    rules: useTurnGames(),
    studying,
    setStudying,
    ply,
    myId,
    game,
    side,
    position,
    players,
    profiles: () => <ReplayProfiles players={players()} people={people()} />,
    scored,
    replay,
    companion,
  };
}

function reviewTitle(record: GameHistoryRecord) {
  return record.moves.length > 0 ? t`Game replay` : t`Game result`;
}

function RecordReview(props: RecordReviewProps): JSX.Element {
  const r = useRecordReview(props);
  const team = () =>
    props.record.result === 'draw' &&
    Boolean(r.game().teamResultLabel?.(props.record.position));
  const outcome = () => recordOutcome(props.record, r.myId());
  return (
    <Show
      when={r.studying() && r.game().Study}
      keyed
      fallback={
        <>
          <DefineBackButton
            onPress={props.onBack}
            label={props.backLabel ?? t`Game history`}
          />
          <DefineSpaceTitle title={reviewTitle(props.record)} />
          <GameReplayScreenView
            pace={r.pace}
            backLabel={props.backLabel}
            bookmark={props.bookmark}
            onExplore={props.explore?.(props.record.id, r.ply())}
            onStudy={r.game().Study ? () => r.setStudying(true) : undefined}
            players={r.players()}
            profiles={r.profiles()}
            download={() => (
              <DownloadGames game={r.game()} rows={[props.record]} single />
            )}
            notation={
              props.record.fromFile
                ? null
                : replayNotation(props.record, r.players(), r.rules)
            }
            copyNotation={(text) => r.clipboard.writeText(text)}
            reportOpen={false}
            scored={r.scored()}
            team={team()}
            outcome={team() && outcome() === 'draw' ? 'team' : outcome()}
            endedAt={props.record.endedAt}
            ply={r.ply()}
            moves={r.replay()}
            moveHeading={r.game().moveHeading?.() ?? ''}
            position={r.position()}
            people={LIVE_PEOPLE}
            onSeek={r.companion.seek}
            review={r.companion.review()}
            boardTip={r.game().companionTip?.(r.position(), r.side())}
            onBack={props.onBack}
            board={<RecordBoard record={props.record} review={r} />}
          />
        </>
      }
    >
      {(Study) => (
        <RecordStudy Study={Study} review={r} record={props.record} />
      )}
    </Show>
  );
}

function RecordStudy(props: {
  Study: NonNullable<GamePresentationAt['Study']>;
  review: ReturnType<typeof useRecordReview>;
  record: GameHistoryRecord;
}) {
  const close = () => props.review.setStudying(false);
  return (
    <>
      <DefineBackButton onPress={close} label={reviewTitle(props.record)} />
      <props.Study
        position={props.review.position()}
        exercises={retryLines(
          props.record,
          props.review.companion.review()?.verdicts ?? [],
          props.review.side(),
          props.review.ply()
        )}
        onExit={close}
      />
    </>
  );
}
type HistoryProps = {
  archiveId?: string;
  puzzleStats?: (() => JSX.Element) | undefined;
  tournaments?: boolean;
  onPlayFriends?: (() => void) | undefined;
  modeControl?: (() => JSX.Element) | undefined;
  gameId: string;
  onBack: () => void;
};

function useArchiveSelection(model: ReturnType<typeof useGameRecords>) {
  const controls = createHistoryControls();
  const rows = useHistoryRows(model);
  function explore(id: string, ply: number, close: () => void) {
    return explorePosition(rows(), id, ply, (next) => {
      controls.onPerformance(null);
      controls.onLine(next);
      close();
    });
  }
  const back = controls.back;
  return { controls, rows, explore, back };
}

function useHistoryList(
  props: HistoryProps,
  model: ReturnType<typeof useGameRecords>,
  open: (record: GameHistoryRecord, ply?: number) => void,
  weekly: (view: WeeklyView) => void
) {
  const choices = useGameChoicesName();
  const games = useTurnGames();
  const { controls, rows, explore, back } = useArchiveSelection(model);
  const files = useHistoryFiles(() => props.gameId, model, open);
  const effective = useHistoryEffectiveQuery(() => controls.query);
  const names = useHistoryNames(
    () =>
      historySearchNeedsNames(
        effective(),
        controls.performance?.dimension === 'player'
      ),
    rows
  );
  const show = () => (
    <>
      <DefineBackButton
        onPress={back() ?? props.onBack}
        label={back() ? t`Game history` : choices()}
      />
      <DefineSpaceTitle title={t`History and stats`} />
      <GameHistoryScreenView
        archiveId={props.archiveId}
        modeControl={props.modeControl}
        puzzleStats={props.puzzleStats}
        files={files}
        practice={<HistoryPractice records={model.records()} />}
        onWeekly={() => weekly({})}
        onTournaments={() => weekly({ tournament: '' })}
        bookmarks={model.bookmarks}
        loading={model.isLoading()}
        statistics={countOutcomes(rows())}
        records={rows()}
        supportsTeamResults={!!games.byId(props.gameId).cooperative}
        hasMore={model.hasMore}
        onLoadMore={
          model.hasMore(controls.gameType)
            ? () => model.loadMore(controls.gameType)
            : undefined
        }
        controls={controls}
        effectiveQuery={effective}
        names={names()}
        namePages={names.groups()}
        people={LIVE_PEOPLE}
        onSelect={(id, ply) => {
          const record = model.records().find((row) => row.id === id);
          if (record) open(record, ply);
        }}
        onPlay={props.onBack}
      />
    </>
  );
  return { show, explore };
}

function historyLabel(view: WeeklyView | null, saved: boolean) {
  return view?.tournament !== undefined
    ? t`Tournaments`
    : view
      ? t`Weekly standings`
      : saved
        ? t`Saved games`
        : t`Game history`;
}
function AllowedGameHistory(props: HistoryProps): JSX.Element {
  const model = useGameRecords(() => props.gameId);

  const [weekly, setWeekly] = createSignal<WeeklyView | null>(null);

  const myId = useMyId();
  const [selected, select] = createSignal<{
    record: GameHistoryRecord;
    ply: number | undefined;
  } | null>(null);
  const list = useHistoryList(
    props,
    model,
    (record, ply) => select({ record, ply }),
    setWeekly
  );
  return (
    <Show
      when={selected()}
      keyed
      fallback={
        <Show when={weekly()} fallback={list.show()}>
          {(view) => (
            <WeeklyRoute
              onPlayFriends={props.onPlayFriends}
              gameId={props.gameId}
              view={view()}
              myId={myId()}
              model={model}
              choose={setWeekly}
              select={(record) => select({ record, ply: undefined })}
            />
          )}
        </Show>
      }
    >
      {(selection) => (
        <RecordReview
          explore={
            weekly() || selection.record.fromFile
              ? undefined
              : (id, ply) => list.explore(id, ply, () => select(null))
          }
          bookmark={
            selection.record.fromFile
              ? undefined
              : model.bookmarks.replay(selection.record)
          }
          backLabel={historyLabel(weekly(), model.bookmarks.active())}
          record={selection.record}
          initialPly={selection.ply}
          onBack={() => select(null)}
        />
      )}
    </Show>
  );
}

/** A game's History and stats: wires `GameHistoryScreenView` to the space. */
export function GameHistory(props: HistoryProps): JSX.Element {
  const choices = useGameChoicesName();
  const space = useSpaceRoomSessionId();
  const owner = useMyId();
  const mode = useHistoryMode(() => props.gameId, props.tournaments);
  const scope = createMemo(() =>
    JSON.stringify([
      owner(),
      space(),
      props.tournaments ? props.gameId : mode.gameId(),
    ])
  );
  const decision = useSpaceDecision(
    () => space() ?? '',
    PERMISSION.gameSessionWatch
  );
  return (
    <DecisionGate
      decision={decision()}
      testId="game-history-denial"
      denied={(denial) => (
        <>
          <DefineBackButton onPress={props.onBack} label={choices()} />
          {props.puzzleStats?.()}
          <Restriction denial={denial} />
        </>
      )}
    >
      <Show when={scope()} keyed>
        {(archiveId) => (
          <GameListVisit gameId={mode.gameId()}>
            <Show
              when={props.tournaments}
              fallback={
                <AllowedGameHistory
                  archiveId={archiveId}
                  puzzleStats={props.puzzleStats}
                  onPlayFriends={props.onPlayFriends}
                  gameId={mode.gameId()}
                  modeControl={mode.control}
                  onBack={props.onBack}
                />
              }
            >
              <TournamentHome
                modeControl={mode.control}
                gameId={mode.gameId()}
                onBack={props.onBack}
                onPlayFriends={props.onPlayFriends}
                review={RecordReview}
              />
            </Show>
          </GameListVisit>
        )}
      </Show>
    </DecisionGate>
  );
}
