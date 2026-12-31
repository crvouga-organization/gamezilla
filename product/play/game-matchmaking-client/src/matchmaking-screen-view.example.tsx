import {
  Portrait,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import { ConnectFourStoryBoard } from '@product/game-session-client/connect-four-story-board.example';
import { Playfield } from '@product/game-ui-client/game-activity';
import { TurnUpdate } from '@product/game-ui-client/game-command';
import { GameSubject } from '@product/game-ui-client/game-subject';
import {
  Player,
  Players,
  TimeLeft,
} from '@product/game-ui-client/participants';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { SpacePersonAvatar } from '@product/spaces-client/space-person-view';
import { AVERY, JORDAN } from '@product/spaces-client/spaces-story.example';
import type { JSX } from '@solidjs/web';
import { createSignal, merge, Show } from 'solid-js';
import { fn } from 'storybook/test';
import {
  MatchmakingScreenView,
  type MatchmakingScreenViewProps,
} from './matchmaking-screen-view';
import type {
  MultiplayerConfirm,
  MultiplayerGameCommands,
  MultiplayerGameView,
  MultiplayerMovesShown,
} from './multiplayer-game-view';
import type { MultiplayerResultShown } from './multiplayer-result-card';
import { SetupReadiness } from './multiplayer-seat';
import { useStoryFind } from './story-find.example';
import { storyPosition, useStoryReview } from './story-review.example';
import { type StorySetup, storySetup } from './story-setup.example';

const resolved = () => fn(() => Promise.resolve());

export const SPEED_RATINGS = [
  { pool: 'bullet', rating: 1500, games: 0 },
  { pool: 'blitz', rating: 1623, games: 41 },
  { pool: 'rapid', rating: 1488, games: 12 },
  { pool: 'classical', rating: 1500, games: 0 },
  { pool: 'daily', rating: 1551, games: 3 },
] as const;

const DROPS = [3, 3, 4, 2, 4];

export function storyMoves(
  shownPly = DROPS.length,
  drops: readonly number[] = DROPS
): MultiplayerMovesShown {
  const moves = drops.map((column, index) => {
    const round = Math.floor(index / 2) + 1;
    const san = String(column + 1);
    const ordinal = `${String(round)}${index % 2 === 0 ? '.' : '...'}`;
    return {
      ply: index + 1,
      san,
      numbering: index % 2 === 0 ? ordinal : '',
      name: `${ordinal} ${san}`,
      participant:
        index % 2 === 0
          ? ({ gameId: games.connectFour, side: 'white' } as const)
          : ({ gameId: games.connectFour, side: 'black' } as const),
    };
  });
  return {
    moves,
    ...storyPosition(moves, shownPly),
    heading: 'Column',
  };
}

export const STORY_GAME: MultiplayerGameView = {
  timeControl: '5+0',
  players: 2,
  leave: 'resign',
  seat: 'plain',
  opponent: 'here',
  draw: 'offer',
  rematch: 'none',
  newOpponent: false,
  reportable: [],
  flip: null,
  moves: storyMoves(),
  record: null,
};

export const STORY_FINISHED_GAME: MultiplayerGameView = {
  ...STORY_GAME,
  leave: null,
  draw: 'none',
  rematch: 'offer',
  newOpponent: true,
  reportable: [{ id: 'bob', side: 'black', name: 'Bob' }],
  record: {
    record: '1. 4 4 2. 5 3 3. 5 1-0',
    finalPosition: 'connect-four:3,3,4,2,4',
  },
};

export function storyCommands(): MultiplayerGameCommands {
  return {
    offerDraw: resolved(),
    acceptDraw: resolved(),
    declineDraw: resolved(),
    offerRematch: resolved(),
    acceptRematch: resolved(),
    declineRematch: resolved(),
    newOpponent: resolved(),
    report: resolved(),
    takeSeatBack: resolved(),
    claimWin: resolved(),
    ask: fn(),
    flip: fn(),
    chooseMove: fn(),
    stepBack: fn(),
    stepForward: fn(),
    goToStart: fn(),
    returnToCurrent: fn(),
    copy: resolved(),
  };
}

export function StoryAvatar(props: {
  readonly who: 'alice' | 'bob';
  readonly purpose: PortraitPurpose;
}): JSX.Element {
  return (
    <SpacePersonAvatar
      person={props.who === 'alice' ? AVERY : JORDAN}
      purpose={props.purpose}
    />
  );
}

function StoryRelationship(props: {
  playing: boolean;
  sideName: string;
}): JSX.Element {
  return (
    <Show when={props.playing}>
      <Status
        subject="identity"
        meaning="current"
        label={
          <>
            You
            <Supplement purpose="description">{` play ${props.sideName}`}</Supplement>
          </>
        }
      />
    </Show>
  );
}
type StorySeatProps = {
  readonly setupWaiting?: boolean | undefined;
  readonly side: 'white' | 'black';
  readonly ownName?: string | undefined;
  readonly watching?: boolean | undefined;
  readonly offline?: boolean | undefined;
  readonly lowClock?: boolean | undefined;
  readonly opening: boolean;
  readonly deciding: boolean;
};
function storyClock(opening: boolean, local: boolean, low: boolean) {
  if (opening) return { remaining: '5:00', duration: '5 minutes' };
  if (!local) return { remaining: '4:12', duration: '4 minutes 12 seconds' };
  return low
    ? { remaining: '0:09', duration: '9 seconds' }
    : { remaining: '3:47', duration: '3 minutes 47 seconds' };
}
function sideLabel(setup: boolean, local: boolean) {
  if (setup) return local ? 'Blue fleet' : 'Red fleet';
  return local ? 'Red' : 'Yellow';
}

function StorySeat(props: StorySeatProps): JSX.Element {
  const local = () => props.side === 'white';
  const who = () => (local() ? 'alice' : 'bob');
  const setup = () => props.setupWaiting !== undefined;
  const sideName = () => sideLabel(setup(), local());
  const low = () => local() && props.lowClock === true;
  const clock = () => storyClock(props.opening, local(), low());
  const active = () => props.deciding && !props.offline;
  return (
    <Player
      scope="match"
      testId={'multiplayer-seat-' + props.side}
      profileId={who()}
      side={props.side}
      identity={{
        gameId: setup() ? games.battleship : games.connectFour,
        side: props.side,
      }}
      sideName={sideName()}
      portrait={<StoryAvatar who={who()} purpose="seat" />}
      name={local() ? `${props.ownName ?? 'River'} (1500)` : 'Bob (1487)'}
      identification={undefined}
      relationship={
        <StoryRelationship
          playing={local() && !props.watching}
          sideName={sideName()}
        />
      }
      facts={
        <>
          <Show when={setup()}>
            <SetupReadiness
              side={props.side}
              ready={local() && props.setupWaiting === true}
            />
          </Show>
          <Show when={props.offline}>
            <Status meaning="warning" label="Offline" />
          </Show>
        </>
      }
      deciding={active()}
      score={undefined}
      participation={undefined}
      time={
        <TimeLeft
          scope="match"
          name={sideName()}
          side={props.side}
          running={active()}
          low={low()}
          remaining={clock().remaining}
          duration={clock().duration}
        />
      }
    />
  );
}

type StoryStageProps = {
  readonly setupWaiting?: boolean | undefined;
  readonly moves?: readonly number[] | undefined;
  readonly onDrop?: ((column: number) => void) | undefined;
  readonly reveal?: boolean | undefined;
  readonly shown?: number | undefined;
  readonly reviewing?: boolean | undefined;
  readonly active: boolean;
  readonly ownName?: string | undefined;
  readonly watching?: boolean | undefined;
  readonly offline?: boolean | undefined;
  readonly answering?: boolean | undefined;

  readonly theirTurn?: boolean | undefined;
  readonly lowClock?: boolean | undefined;
  readonly preparation?: JSX.Element;
  readonly feedback?: JSX.Element;
};
export function StoryStage(props: StoryStageProps): JSX.Element {
  const drops = () =>
    props.moves ?? DROPS.slice(0, props.shown ?? DROPS.length);
  return (
    <Playfield
      source="match"
      versus={
        props.reveal && props.active
          ? { id: 'opening', names: [props.ownName ?? 'River', 'Bob'] }
          : undefined
      }
      participants={2}
      preparation={props.preparation}
      feedback={props.feedback}
      players={
        <Players scope="match">
          <StorySeat
            opening={drops().length === 0}
            setupWaiting={props.setupWaiting}
            side="white"
            ownName={props.ownName}
            watching={props.watching}
            offline={props.offline}
            lowClock={props.lowClock}
            deciding={props.active && !props.theirTurn}
          />
          <StorySeat
            opening={drops().length === 0}
            setupWaiting={props.setupWaiting}
            side="black"
            deciding={props.theirTurn === true}
          />
        </Players>
      }
    >
      <Show when={props.setupWaiting === undefined}>
        <ConnectFourStoryBoard
          onDrop={props.onDrop}
          moves={drops()}
          interactive={
            !props.reviewing &&
            props.active &&
            props.theirTurn !== true &&
            props.watching !== true &&
            props.offline !== true
          }
          drawOffered={props.answering === true}
        />
      </Show>
    </Playfield>
  );
}

export function StoryAnnouncement(props: {
  readonly title: string;
  readonly detail?: string | undefined;
  readonly answer?: boolean | undefined;

  readonly actor?: 'opponent' | 'viewer' | undefined;
  readonly lowTime?: boolean | undefined;
}): JSX.Element {
  return (
    <TurnUpdate
      event="match"
      title={props.title}
      detail={props.detail}
      deadline={undefined}
      actor={props.actor ?? 'viewer'}
      lowTime={props.lowTime === true}
      answerRequired={props.answer === true}
      testId="multiplayer-announcement"
    />
  );
}

export const STORY_PARAMETERS = {
  appRouter: true,
  controls: {
    exclude: [
      'denial',
      'commandDenial',
      'gamesLeft',
      'find',
      'search',
      'searchBoard',
      'searchStats',
      'waitingHelp',
      'waitingCrowd',
      'you',
      'ratings',
      'game',
      'commands',
      'board',
      'setup',
      'status',
      'goal',
      'result',
    ],
  },
};

export function storyArgs(): MatchmakingScreenViewProps {
  return {
    title: 'Connect Four',
    goal: 'Drop discs in turn. Four of yours in a row wins.',
    stage: 'idle',
    onLeave: fn(),
    error: null,
    online: true,
    find: { players: 2, timed: false, timeControl: '5+0' },
    onChooseTimeControl: fn(),
    onChooseStakes: fn(),
    onFind: resolved(),
    search: null,
    ratings: [{ pool: 'game', rating: 1512, games: 34 }],
    game: null,
    commands: storyCommands(),
    board: () => null,
    confirming: null,
    manyPlayers: false,
    onConfirm: resolved(),
    onCloseConfirm: fn(),
  };
}

type PairingChanges = Pick<
  MatchmakingScreenViewProps,
  'stage' | 'onFind' | 'game' | 'board' | 'status'
>;
type PlayChanges = Pick<
  MatchmakingScreenViewProps,
  'you' | 'searchBoard' | 'board' | 'status' | 'result' | 'setup'
>;
export function StoryPlaces(
  input: { match: MatchmakingScreenViewProps } & (PairingChanges | PlayChanges)
): JSX.Element {
  const props = merge(() => input.match, input);
  const finding = useStoryFind(props);
  const [asked, setAsked] = createSignal<MultiplayerConfirm | null>(null);
  return (
    <MatchmakingScreenView
      title={props.title}
      goal={props.goal}
      stage={props.stage}
      onLeave={props.onLeave}
      onCancelSearch={props.onLeave}
      denial={props.denial}
      commandDenial={props.commandDenial}
      error={props.error}
      online={props.online}
      devicePending={props.devicePending === true}
      onFind={props.onFind}
      returnTo={props.returnTo}
      onReturn={props.onReturn}
      onReview={props.onReview}
      gamesLeft={props.gamesLeft}
      boardPending={props.boardPending}
      search={props.search}
      searchBoard={props.searchBoard}
      searchStats={props.searchStats}
      waitingHelp={props.waitingHelp}
      waitingCrowd={props.waitingCrowd}
      you={props.you}
      ratings={props.ratings}
      game={props.game}
      board={props.board}
      reactions={props.reactions}
      status={props.status}
      setup={props.setup}
      result={props.result}
      manyPlayers={props.manyPlayers}
      onConfirm={props.onConfirm}
      commands={{
        ...props.commands,
        ask: (kind) => {
          props.commands.ask(kind);
          setAsked(kind);
        },
      }}
      confirming={asked() ?? props.confirming}
      onCloseConfirm={() => {
        props.onCloseConfirm();
        setAsked(null);
      }}
      find={finding.find()}
      onChooseTimeControl={finding.chooseTimeControl}
      onChooseStakes={finding.chooseStakes}
    />
  );
}

export type StorySlots = {
  readonly gameId?: string;
  readonly reveal?: boolean | undefined;
  readonly shown?: number;
  readonly ownName?: string;
  readonly watching?: boolean;
  readonly offline?: boolean;
  readonly announcement?: {
    readonly title: string;
    readonly detail?: string;
    readonly answer?: boolean;
    readonly actor?: 'opponent' | 'viewer';
  };
  readonly lowClock?: boolean;
  readonly result?: MultiplayerResultShown;
  readonly setup?: StorySetup;
};

export function renderStory(slots: StorySlots = {}) {
  return (args: MatchmakingScreenViewProps): JSX.Element => {
    const match = useStoryReview(args);
    const offline = () => slots.offline === true || !args.online;
    const fleet = slots.setup && storySetup(slots.setup, offline);
    return (
      <GameSubject
        gameId={
          slots.gameId ?? (slots.setup ? games.battleship : games.connectFour)
        }
      >
        <StoryPlaces
          match={match}
          you={{
            avatar: <Portrait purpose="player" subject="person" />,
            name: args.you?.name ?? 'River',
          }}
          searchBoard={
            args.searchBoard ?? {
              board: <ConnectFourStoryBoard moves={[]} interactive={false} />,
            }
          }
          board={(stage) => (
            <StoryStage
              setupWaiting={fleet?.ready()}
              reveal={slots.reveal}
              shown={slots.shown ?? match.game?.moves?.shownPly}
              reviewing={stage.reviewing}
              ownName={slots.ownName}
              watching={fleet?.watching ?? slots.watching}
              offline={offline()}
              answering={slots.announcement?.answer === true}
              theirTurn={slots.announcement?.actor === 'opponent'}
              lowClock={slots.lowClock}
              active={fleet?.choosing() ?? slots.announcement !== undefined}
              preparation={stage.setup}
              feedback={stage.feedback}
            />
          )}
          status={
            slots.announcement === undefined ? undefined : (
              <StoryAnnouncement
                title={slots.announcement.title}
                detail={slots.announcement.detail}
                answer={slots.announcement.answer}
                actor={slots.announcement.actor}
                lowTime={slots.lowClock}
              />
            )
          }
          result={slots.result}
          setup={fleet?.setup}
        />
      </GameSubject>
    );
  };
}
