import { mock } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  MatchmakingScreenView,
  type MatchmakingScreenViewProps,
} from '@product/game-matchmaking-client/matchmaking-screen-view';
import type {
  MultiplayerGameCommands,
  MultiplayerGameView,
} from '@product/game-matchmaking-client/multiplayer-game-view';
import type { MultiplayerStage } from '@product/game-matchmaking-client/use-multiplayer-stage';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import { Playfield } from '@product/game-ui-client/game-activity';

import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

const accepted = () => mock(() => Promise.resolve());

export const GAME: MultiplayerGameView = {
  matchId: 'match-1',
  players: 2,
  leave: 'resign',
  seat: 'plain',
  absence: null,
  draw: 'offer',
  rematch: 'none',
  newOpponent: false,
  reportable: [],
  flip: { flipped: false },
  moves: {
    moves: [
      { ply: 1, san: 'e4', numbering: '1.', name: '1. e4' },
      { ply: 2, san: 'e5', numbering: '', name: '1... e5' },
    ],
    shownPly: 2,
    reviewing: null,
  },
  record: null,
};

export const FINISHED: MultiplayerGameView = {
  ...GAME,
  leave: null,
  draw: 'none',
  rematch: 'offer',
  newOpponent: true,
  reportable: [{ id: 'bob', side: 'black', name: 'Bob' }],
  record: { record: '1. e4 e5 1-0', finalPosition: 'final' },
};

function commands(): MultiplayerGameCommands {
  return {
    offerDraw: accepted(),
    acceptDraw: accepted(),
    declineDraw: accepted(),
    offerRematch: accepted(),
    acceptRematch: accepted(),
    declineRematch: accepted(),
    newOpponent: accepted(),
    report: accepted(),
    takeSeatBack: accepted(),
    claimWin: accepted(),
    ask: mock(() => undefined),
    flip: mock(() => undefined),
    chooseMove: mock(() => undefined),
    stepBack: mock(() => undefined),
    stepForward: mock(() => undefined),
    goToStart: mock(() => undefined),
    returnToCurrent: mock(() => undefined),
    copy: accepted(),
  };
}

type ScreenProps = Omit<MatchmakingScreenViewProps, 'stage' | 'board'>;
type Overrides = Partial<ScreenProps>;

function base(): ScreenProps {
  return {
    title: 'Connect Four',
    onLeave: mock(() => undefined),
    error: null,
    online: true,
    find: { players: 2, timed: false, timeControl: '5+0' },
    onChooseTimeControl: mock(() => undefined),
    onChooseStakes: mock(() => undefined),
    onFind: accepted(),
    search: {
      players: 2,
      gameName: 'Chess',
      gameId: games.chess,
      timeControl: '5+0',
      seconds: 3,
    },
    ratings: [{ pool: 'game', rating: 1512, games: 7 }],
    game: GAME,
    commands: commands(),
    confirming: null,
    manyPlayers: false,
    onConfirm: accepted(),
    onCloseConfirm: mock(() => undefined),
    result: {
      verdict: 'won',
      title: 'You won the multiplayer game.',
      caption: 'By resignation.',
    },
  };
}

function fixtureBoard(slots: {
  setup?: JSX.Element;
  feedback?: JSX.Element;
}): JSX.Element {
  return (
    <Playfield
      source="match"
      participants={2}
      players={null}
      feedback={slots.feedback}
    >
      {slots.setup}
      <Observation testId="slot-board">board</Observation>
    </Playfield>
  );
}

function Screen(props: {
  readonly screen: ScreenProps;
  readonly stage: MultiplayerStage;
  readonly chosen: string | null;
  readonly setChosen: (value: string) => void;
  readonly stakes: PlayStakes | null;
  readonly setStakes: (value: PlayStakes) => void;
}): JSX.Element {
  return (
    <MatchmakingScreenView
      title={props.screen.title}
      goal={props.screen.goal}
      onLeave={props.screen.onLeave}
      denial={props.screen.denial}
      commandDenial={props.screen.commandDenial}
      error={props.screen.error}
      online={props.screen.online}
      devicePending={props.screen.devicePending === true}
      onFind={props.screen.onFind}
      returnTo={props.screen.returnTo}
      onReturn={props.screen.onReturn}
      onReview={props.screen.onReview}
      gamesLeft={props.screen.gamesLeft}
      search={props.screen.search}
      onCancelSearch={props.screen.onCancelSearch}
      searchBoard={props.screen.searchBoard}
      searchStats={props.screen.searchStats}
      waitingHelp={props.screen.waitingHelp}
      waitingCrowd={props.screen.waitingCrowd}
      you={props.screen.you}
      ratings={props.screen.ratings}
      game={props.screen.game}
      boardPending={props.screen.boardPending}
      commands={props.screen.commands}
      result={props.screen.result}
      confirming={props.screen.confirming}
      manyPlayers={props.screen.manyPlayers}
      onConfirm={props.screen.onConfirm}
      onCloseConfirm={props.screen.onCloseConfirm}
      stage={props.stage}
      find={{
        ...props.screen.find,
        timeControl: props.chosen ?? props.screen.find.timeControl,
        stakes: props.stakes ?? props.screen.find.stakes,
      }}
      onChooseTimeControl={props.setChosen}
      onChooseStakes={props.setStakes}
      board={fixtureBoard}
      status={<Observation testId="slot-status">status</Observation>}
      setup={{
        get pending() {
          return props.screen.setup?.pending ?? false;
        },
        board: <Observation testId="slot-setup">setup</Observation>,
      }}
    />
  );
}

export function mountScreen(options: {
  readonly stage: MultiplayerStage;
  readonly width?: number;
  readonly props?: Overrides;
  readonly frame?: FramePort;
}) {
  const time = createHarnessClock();
  const [stage, setStage] = createSignal(options.stage);
  const [props, setProps] = createSignal({ ...base(), ...options.props });
  const [chosen, setChosen] = createSignal<string | null>(null);
  const [stakes, setStakes] = createSignal<PlayStakes | null>(null);
  const view = renderWithI18n(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      frame={options.frame}
    >
      <TaskContext viewport={{ width: options.width ?? 390, height: 900 }}>
        <Screen
          screen={props()}
          stage={stage()}
          chosen={chosen()}
          setChosen={setChosen}
          stakes={stakes()}
          setStakes={setStakes}
        />
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return {
    ...view,
    advance: (ms: number) => settled(() => time.clock.advance(ms)),
    props,
    setStage: (next: MultiplayerStage) => settled(() => setStage(next)),
    set: (next: Overrides) =>
      settled(() => setProps((current) => ({ ...current, ...next }))),
  };
}

function settled<Result>(change: () => Result): Result {
  const result = change();
  flush();
  return result;
}
