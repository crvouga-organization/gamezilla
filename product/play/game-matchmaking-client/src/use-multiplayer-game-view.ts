import { useClipboard } from '@platform/device-client/solid';
import {
  bothHaveMoved,
  isFinished,
  type MultiplayerGame,
  type MultiplayerSide,
  matchActions,
} from '@product/game-matchmaking-shared/game-state';
import { stakesOf } from '@product/game-matchmaking-shared/match-choice';
import { reportableOpponents } from '@product/game-matchmaking-shared/match-result-mutations';
import {
  computerPlays,
  matchTurnLimit,
  standInSides,
  stayedPeople,
} from '@product/game-matchmaking-shared/match-turn-limit';
import {
  multiplayerPeople,
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo } from 'solid-js';
import { gameRecord } from './game-record';
import type {
  MatchAbsence,
  MultiplayerConfirm,
  MultiplayerGameCommands,
  MultiplayerGameView,
  MultiplayerMovesShown,
  MultiplayerRecordView,
} from './multiplayer-game-view';
import {
  type MultiplayerOfferStatus,
  multiplayerOfferStatus,
} from './multiplayer-offer';
import { timeControlText } from './time-control-name';
import { useMatchAbsence } from './use-match-absence';
import type { MultiplayerControlsModel } from './use-multiplayer-controls';
import type { MultiplayerData } from './use-multiplayer-data';
import { useOfflineSince } from './use-offline-since';
import type { OwnBoard } from './use-own-board';
import { shownProfileId, useShownName } from './use-shown-name';
import { useUnavailableOpponent } from './use-unavailable-opponent';

type SideNames = Readonly<Record<MultiplayerSide, string>>;

function useSideNames(
  game: Accessor<MultiplayerGame | null>
): Accessor<SideNames> {
  const white = useShownName(() => shownProfileId(game(), 'white'));
  const black = useShownName(() => shownProfileId(game(), 'black'));
  const red = useShownName(() => shownProfileId(game(), 'red'));
  const blue = useShownName(() => shownProfileId(game(), 'blue'));
  return () => ({ white: white(), black: black(), red: red(), blue: blue() });
}

function useGameRecord(
  game: Accessor<MultiplayerGame | null>,
  names: Accessor<SideNames>
): Accessor<MultiplayerRecordView | null> {
  const rules = useTurnGames();
  return createMemo(() => {
    const current = game();
    if (current === null) return null;
    const record = gameRecord(current, names(), rules);
    return record === null ? null : { record, finalPosition: current.fen };
  });
}

function movesOf(view: OwnBoard, gameId: string): MultiplayerMovesShown {
  const earlier = view.earlier();
  return {
    gameId,
    moves: view.moves(),
    shownPly: view.shownPly(),
    reviewing: earlier === null ? null : { after: earlier.move?.name ?? null },
  };
}

type GameViewData = Pick<
  MultiplayerData,
  'game' | 'myId' | 'execution' | 'presence'
>;

type GameViewDeps = {
  readonly data: GameViewData;
  readonly view: OwnBoard;
  readonly rules: ReturnType<typeof useTurnGames>;
  readonly presentation: ReturnType<typeof useGamePresentation>;
  readonly absence: Accessor<MatchAbsence | null>;
  readonly unavailableOpponent: Accessor<boolean>;
  readonly names: Accessor<SideNames>;
};

function offerVotes(status: MultiplayerOfferStatus) {
  return status.agreed > 0 && status.total > 2
    ? { agreed: status.agreed, total: status.total }
    : undefined;
}

function seatOf(
  game: MultiplayerGame,
  myId: string,
  rules: ReturnType<typeof useTurnGames>
): MultiplayerGameView['seat'] {
  if (game.outcome !== 'ongoing') return 'plain';
  if (computerPlays(game, myId)) return 'left';
  return matchTurnLimit(game, rules) !== null && bothHaveMoved(game)
    ? 'kept'
    : 'plain';
}

function commandsOf(
  game: MultiplayerGame,
  {
    data,
    unavailableOpponent,
  }: Pick<GameViewDeps, 'data' | 'unavailableOpponent'>,
  hasTurns: boolean
): Pick<
  MultiplayerGameView,
  'leave' | 'draw' | 'drawVotes' | 'rematch' | 'rematchVotes' | 'newOpponent'
> {
  const myId = data.myId();
  const playing = multiplayerSideOf(game, myId) !== null;

  const seated = playing && !computerPlays(game, myId);
  const over = playing && game.outcome !== 'ongoing';
  const actions = matchActions(
    game,
    hasTurns ? undefined : data.execution()?.started === true
  );
  const drawStatus = multiplayerOfferStatus({
    game,
    open: seated && actions.draw,
    actorId: myId,
    offerBy: game.draw_offer_by,
    votes: game.draw_votes,
    people: stayedPeople(game),
  });
  const rematchStatus = multiplayerOfferStatus({
    game,
    open:
      over &&
      isFinished(game.outcome) &&
      standInSides(game).length === 0 &&
      !unavailableOpponent(),
    actorId: myId,
    offerBy: game.rematch_offer_by,
    votes: game.rematch_votes,
  });
  return {
    leave: seated ? actions.leave : null,
    draw: drawStatus.state,
    drawVotes: offerVotes(drawStatus),
    rematch: rematchStatus.state,
    rematchVotes: offerVotes(rematchStatus),
    newOpponent: over,
  };
}

function reportableOf(
  game: MultiplayerGame,
  { data, names }: Pick<GameViewDeps, 'data' | 'names'>
): MultiplayerGameView['reportable'] {
  if (!isFinished(game.outcome)) return [];
  const opponents = reportableOpponents(game, data.myId());
  return multiplayerSides(game)
    .map((side) => ({ side, id: shownProfileId(game, side) }))
    .filter(({ id }) => opponents.includes(id))
    .map(({ side, id }) => ({ id, side, name: names()[side] }));
}

function flipOf(
  game: MultiplayerGame,
  hasTurns: boolean,
  { view, presentation }: GameViewDeps
): MultiplayerGameView['flip'] {
  return hasTurns && presentation(game.fen).canFlip
    ? { flipped: view.flipped() }
    : null;
}

function movesViewOf(
  game: MultiplayerGame,
  hasTurns: boolean,
  deps: GameViewDeps
): MultiplayerGameView['moves'] {
  if (!hasTurns) return null;
  const presentation = deps.presentation(game.fen);
  return {
    ...movesOf(deps.view, presentation.id),
    heading: presentation.moveHeading?.() || undefined,
  };
}

function gameViewOf(
  game: MultiplayerGame,
  deps: GameViewDeps,
  record: MultiplayerRecordView | null
): MultiplayerGameView {
  const { presentation, rules } = deps;
  const hasTurns = rules.turnsForPosition(game.fen) !== undefined;
  return {
    matchId: game.id,
    watching: multiplayerSideOf(game, deps.data.myId()) === null,
    timeControl: timeControlText(game.time_control) || undefined,
    target: presentation(game.fen).frame.target?.(game.fen),
    players: multiplayerPeople(game).length,
    ...commandsOf(game, deps, hasTurns),
    reportable: reportableOf(game, deps),
    seat: seatOf(game, deps.data.myId(), rules),
    absence: deps.absence(),
    stakes: stakesOf(game),
    flip: flipOf(game, hasTurns, deps),
    moves: movesViewOf(game, hasTurns, deps),
    record,
  };
}

export function useMultiplayerGameView(
  data: GameViewData,
  view: OwnBoard
): Accessor<MultiplayerGameView | null> {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const names = useSideNames(data.game);
  const record = useGameRecord(data.game, names);
  const absence = useMatchAbsence({
    game: data.game,
    myId: data.myId,
    presence: data.presence,
    execution: data.execution,
    offlineSince: useOfflineSince(),
  });
  const deps: GameViewDeps = {
    data,
    view,
    rules,
    presentation,
    absence,
    unavailableOpponent: useUnavailableOpponent(data.game, data.myId),
    names,
  };
  return createMemo((): MultiplayerGameView | null => {
    const game = data.game();
    if (game === null) return null;
    return gameViewOf(game, deps, record());
  });
}

export function useMultiplayerGameCommands(
  controls: MultiplayerControlsModel,
  view: OwnBoard,
  ask: (kind: MultiplayerConfirm) => void,
  report: MultiplayerGameCommands['report']
): MultiplayerGameCommands {
  const clipboard = useClipboard();
  return {
    takeSeatBack: controls.takeSeatBack,
    claimWin: controls.claimWin,
    offerDraw: controls.offerDraw,
    acceptDraw: controls.acceptDraw,
    declineDraw: controls.declineDraw,
    offerRematch: controls.offerRematch,
    acceptRematch: controls.acceptRematch,
    declineRematch: controls.declineRematch,
    newOpponent: controls.newOpponent,
    report,
    ask,
    flip: view.flip,
    chooseMove: view.chooseMove,
    stepBack: view.stepBack,
    stepForward: view.stepForward,
    goToStart: view.goToStart,
    returnToCurrent: view.returnToCurrent,
    copy: (text) => clipboard.writeText(text),
  };
}
