import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameFrameBoardProps } from '@platform/turn-game-shared/game-frame';
import type { GameArrival } from '@platform/turn-game-shared/game-presentation';
import { useVisibleTurn } from '@product/app-module-client/device-notices-slot';
import type {
  MultiplayerGame,
  MultiplayerSide,
} from '@product/game-matchmaking-shared/game-state';
import { awaitingSetups } from '@product/game-matchmaking-shared/game-state';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import {
  MULTIPLAYER_SIDES,
  multiplayerSideOf,
  multiplayerSides,
} from '@product/game-matchmaking-shared/multiplayer-roster';
import { isDailyTimeControl } from '@product/game-matchmaking-shared/time-control';
import { ConfirmedSimulationProvider } from '@product/game-session-client/confirmed-simulation';
import { Playfield } from '@product/game-ui-client/game-activity';
import { Players } from '@product/game-ui-client/participants';
import type { SafetySubmission } from '@product/spaces-client/player-safety';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';
import { MultiplayerFrameBoard } from './multiplayer-frame-board';
import type { MatchAbsence } from './multiplayer-game-view';
import type { MultiplayerViewer } from './multiplayer-seat';
import { MultiplayerSeat } from './multiplayer-seat';
import { MultiplayerStatus } from './multiplayer-status';
import { useLowOnTime } from './use-low-on-time';
import type { MatchRoomClient } from './use-match-room';
import type { SimulationReport } from './use-matched-cues';
import { useMatchedSimulation } from './use-matched-simulation';
import { useMultiplayerViewer } from './use-multiplayer-viewer';
import type { OwnBoard } from './use-own-board';
import { shownProfileId, useShownName } from './use-shown-name';

const otherSide = (side: MultiplayerSide): MultiplayerSide =>
  side === 'white' ? 'black' : 'white';

type BoardProps = {
  readonly onSafety?: SafetySubmission | undefined;
  readonly game: MultiplayerGame;
  readonly room: MatchRoomClient | null;
  readonly myId: string;
  readonly connected: boolean;
  readonly moving: boolean;
  readonly reviewing?: boolean | undefined;
  readonly syncKey: number;
  readonly arrival: GameArrival | null;
  readonly view: OwnBoard;
  readonly onMove: (uci: string) => Promise<void>;
  /** The viewer's own private setup in this game, if it has one. */
  readonly ownSetup: string | null;
  /** The viewer's own dealt hand in this game, if it deals hands. */
  readonly ownHand: string | null;
  readonly preparation?: JSX.Element;
  /** A refused move, drawn on the board. */
  readonly feedback?: JSX.Element;
  /** Hears the board's own words about live play, for the status line. */
  readonly onBoardLine?: ((line: string | null) => void) | undefined;
  readonly onSimulation?: ((report: SimulationReport) => void) | undefined;
};

function Seats(props: {
  readonly onSafety: SafetySubmission | undefined;
  readonly seats: GameFrameBoardProps['seats'];
  readonly game: MultiplayerGame;
  readonly position: string;
  readonly near: MultiplayerSide;
  readonly ownSide: MultiplayerSide;
  readonly viewer: MultiplayerViewer;
  readonly connected: boolean;
}): JSX.Element {
  const sides = (): readonly MultiplayerSide[] => [
    props.near,
    ...multiplayerSides(props.game).filter((side) => side !== props.near),
  ];
  return (
    <Players scope="match">
      <For each={sides()}>
        {(side) => (
          <MultiplayerSeat
            onSafety={props.onSafety}
            seatName={props.seats.find((seat) => seat.side === side)?.name}
            game={props.game}
            position={props.position}
            side={side}
            own={side === props.ownSide}
            near={side === props.near}
            viewer={props.viewer}
            connected={side === props.near ? props.connected : undefined}
          />
        )}
      </For>
    </Players>
  );
}

function gameMark(
  props: BoardProps & { readonly canMove: boolean },
  shown: string
) {
  return {
    id: props.game.id,
    canMove: props.canMove,
    current: props.view.earlier() === null,
    daily: isDailyTimeControl(props.game.time_control),
    revision: props.game.revision,
    position: props.game.fen,
    shown,
    outcome: props.game.outcome,
    reason: props.game.reason ?? '',
  };
}
type StageProps = BoardProps & {
  readonly viewer: MultiplayerViewer;
  readonly ownSide: MultiplayerSide;
  readonly canMove: boolean;
  readonly simulation: ReturnType<typeof useMatchedSimulation>;
};

const boardPosition = (props: StageProps): string =>
  props.simulation.position() ?? props.view.earlier()?.fen ?? props.game.fen;

const boardLastAction = (props: StageProps) =>
  props.simulation.active()
    ? null
    : (props.view.moves()[props.view.shownPly() - 1]?.action ?? null);

const boardSimulation = (props: StageProps) =>
  props.simulation.active() ? props.simulation.controls() : undefined;

const drawToAnswer = (props: StageProps): boolean =>
  props.canMove &&
  Boolean(props.game.draw_offer_by) &&
  props.game.draw_offer_by !== props.myId;

function useBoardSeats(props: StageProps) {
  const names = new Map(
    MULTIPLAYER_SIDES.map((side) => [
      side,
      useShownName(() => shownProfileId(props.game, side)),
    ])
  );
  return () =>
    multiplayerSides(props.game).map((side) => ({
      side,
      name: names.get(side)?.() || undefined,
    }));
}

function planningSeat(props: StageProps) {
  if (
    props.simulation.active() ||
    props.view.earlier() !== null ||
    !isBeingPlayed(props)
  )
    return null;
  return multiplayerSideOf(props.game, props.myId);
}

function useStageBoardProps(
  props: StageProps,
  nearSide: () => MultiplayerSide
): GameFrameBoardProps {
  const seats = useBoardSeats(props);
  return {
    get position() {
      return boardPosition(props);
    },
    get lastAction() {
      return boardLastAction(props);
    },
    get simulation() {
      return boardSimulation(props);
    },
    get orientation() {
      return nearSide();
    },
    get livePlayer() {
      return planningSeat(props);
    },
    get interactive() {
      return props.canMove && props.view.earlier() === null;
    },
    get syncKey() {
      return props.syncKey;
    },
    get arrival() {
      return props.arrival;
    },
    testId: 'multiplayer-board',
    get setup() {
      return props.ownSetup;
    },
    get hand() {
      return props.ownHand;
    },
    committed: [],
    commitment: null,
    get drawToAnswer() {
      return drawToAnswer(props);
    },
    get finalPosition() {
      return props.game.outcome === 'ongoing' ? undefined : props.game.fen;
    },
    get viewer() {
      return multiplayerSideOf(props.game, props.myId);
    },
    get seats() {
      return seats();
    },
    onAction: (action) => {
      void props.onMove(action);
    },
  };
}

function BoardStage(props: StageProps): JSX.Element {
  const shown = () =>
    props.simulation.position() ?? props.view.earlier()?.fen ?? props.game.fen;
  const nearSide = (): MultiplayerSide =>
    props.view.flipped() ? otherSide(props.ownSide) : props.ownSide;
  const board = useStageBoardProps(props, nearSide);
  const lookup = useGamePresentation();
  const presentation = () => lookup(props.game.fen);
  return (
    <Playfield
      source="match"
      versus={
        props.game.outcome === 'ongoing' && props.view.moves().length === 0
          ? {
              id: props.game.id,
              names: board.seats.map((seat) => seat.name || seat.side),
            }
          : undefined
      }
      preparation={props.preparation}
      participants={multiplayerSides(props.game).length}
      feedback={props.feedback}
      field={presentation().frame.playfield}
      state={gameMark(props, shown())}
      players={
        <Seats
          onSafety={props.onSafety}
          seats={board.seats}
          game={props.game}
          position={board.position}
          near={nearSide()}
          ownSide={props.ownSide}
          viewer={props.viewer}
          connected={props.connected}
        />
      }
    >
      <ConfirmedSimulationProvider
        source={
          props.reviewing || props.view.earlier() !== null
            ? undefined
            : props.simulation.confirmed
        }
      >
        <MultiplayerFrameBoard
          game={presentation()}
          board={board}
          onLine={props.onBoardLine}
        />
      </ConfirmedSimulationProvider>
    </Playfield>
  );
}

function isBeingPlayed(props: BoardProps): boolean {
  return (
    !props.reviewing &&
    props.connected &&
    props.game.outcome === 'ongoing' &&
    props.game.paused_at_ms === null &&
    !awaitingSetups(props.game) &&
    !computerPlays(props.game, props.myId)
  );
}

function useBoardSimulation(props: BoardProps) {
  const simulation = useMatchedSimulation(
    () => props.game,
    () => props.room,
    () => props.myId,
    () => props.connected
  );
  const gameId = createMemo(() => props.game.id);
  const position = createMemo(() =>
    simulation.active() ? simulation.position() : null
  );
  createSteadyEffect(
    () => ({
      report: props.onSimulation,
      gameId: gameId(),
      position: position(),
    }),
    ({ report, gameId, position }) => {
      report?.({ gameId, position });
    }
  );
  return { gameId, simulation };
}

/**
 * The matched game's stage: the seats around the board on the position
 * this device shows, under whatever lies over it. The stage is one element
 * (`GameBoardStage`), so a screen can hold it still.
 */
export function MultiplayerBoard(props: BoardProps): JSX.Element {
  const VisibleTurn = useVisibleTurn();
  const { gameId, simulation } = useBoardSimulation(props);
  const { ownSide, participant, viewer } = useMultiplayerViewer(
    () => props.game,
    () => props.myId
  );
  const canMove = () =>
    participant() &&
    isBeingPlayed(props) &&
    !props.moving &&
    (simulation.active()
      ? !simulation.controls().paused && !simulation.controls().stale
      : props.game.turn === props.myId);
  return (
    <>
      <Show
        when={
          canMove() &&
          isDailyTimeControl(props.game.time_control) &&
          props.view.earlier() === null
        }
      >
        <VisibleTurn gameId={gameId()} revision={props.game.revision} />
      </Show>
      <BoardStage
        onSafety={props.onSafety}
        game={props.game}
        room={props.room}
        myId={props.myId}
        connected={props.connected}
        moving={props.moving}
        reviewing={props.reviewing}
        syncKey={props.syncKey}
        arrival={props.arrival}
        view={props.view}
        onMove={props.onMove}
        ownSetup={props.ownSetup}
        ownHand={props.ownHand}
        preparation={props.preparation}
        feedback={props.feedback}
        onBoardLine={props.onBoardLine}
        onSimulation={props.onSimulation}
        viewer={viewer()}
        ownSide={ownSide()}
        canMove={canMove()}
        simulation={simulation}
      />
    </>
  );
}

/**
 * The one line that says where the matched game stands: whose turn, a
 * clock low on time, an offer. It is the screen's live announcement while
 * the game is played.
 */
export function MultiplayerGameStatus(props: {
  readonly game: MultiplayerGame;
  readonly myId: string;
  /** The board's own words about live play, said in place of the turn. */
  readonly boardLine?: string | null | undefined;
  readonly absence?: MatchAbsence | null | undefined;
}): JSX.Element {
  const lowOnTime = useLowOnTime(() => props.game);
  const { viewer, winnerName } = useMultiplayerViewer(
    () => props.game,
    () => props.myId
  );
  return (
    <MultiplayerStatus
      game={props.game}
      viewer={viewer()}
      winnerName={winnerName()}
      lowOnTime={lowOnTime()}
      boardLine={props.boardLine}
      absence={props.absence}
    />
  );
}
