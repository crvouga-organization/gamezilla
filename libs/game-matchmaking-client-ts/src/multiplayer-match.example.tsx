import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { awaitingSetups } from '@libs/game-matchmaking-shared-ts/game-state';
import { connectFourAfter } from '@libs/game-session-client-ts/connect-four-story-game.example';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import {
  AVERY,
  CASEY,
  JORDAN,
  MORGAN,
  PLAYBOT,
  ROBIN,
  SAM,
} from '@libs/spaces-client-ts/spaces-story.example';
import { GameSubject } from '@pkgs/game-ui-client-ts/game-subject';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import type { MatchmakingScreenViewProps } from './matchmaking-screen-view';
import {
  StoryPlaces,
  storyArgs,
  storyCommands,
} from './matchmaking-screen-view.example';
import { MultiplayerBoard, MultiplayerGameStatus } from './multiplayer-board';
import {
  FLEET_START,
  HEARTS_ROUND,
  MATCH_GAMES,
  MATCH_PRESENTATIONS,
} from './multiplayer-match-games.example';
import { multiplayerResultShown } from './multiplayer-outcome';
import {
  MultiplayerSetupActions,
  MultiplayerSetupBoard,
  SetupStatusLine,
} from './multiplayer-private-setup';
import { useMultiplayerGameView } from './use-multiplayer-game-view';
import { useMultiplayerPrivateSetup } from './use-multiplayer-private-setup';
import { useOwnBoard } from './use-own-board';

/** Every story opens at this moment, Tuesday 14 November 2023, 22:13 UTC. */
export const STORY_NOW = 1_700_000_000_000;

const PEOPLE = [AVERY, JORDAN, MORGAN, ROBIN, SAM, CASEY, PLAYBOT];

type Row = Record<string, unknown>;

function isRowList<T extends Row>(rows: readonly Row[]): rows is readonly T[] {
  return rows.every((row) => typeof row === 'object' && row !== null);
}

function profileRows<T extends Row>(statement: Sql<T>): readonly T[] {
  const rows: readonly Row[] = /FROM profile\b/.test(statement.sql)
    ? PEOPLE.filter((person) => statement.values.includes(person.id)).map(
        (person) => ({
          id: person.id,
          username: person.name,
          deleted_at: null,
          avatar_config: person.avatarConfig,
          account_kind: person.bot ? 'synthetic' : 'account',
        })
      )
    : [];
  if (!isRowList<T>(rows)) throw new Error('story rows must be records');
  return rows;
}

function unused(): never {
  throw new Error('This story never calls the sync engine');
}

/** Only the players' profiles are on this device. */
function storyEngine(online: boolean): SyncEngine {
  const status = { ...INITIAL_SYNC_STATUS, online };
  const engine: SyncEngine = {
    db: {
      connect: async () => undefined,
      disconnect: async () => undefined,
      query: async () => [],
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
      transaction: (body) => body(engine.db),
      prepare: unused,
    },
    watch: (statement) => {
      const rows = profileRows(statement);
      return {
        getSnapshot: () => rows,
        getHydrated: () => true,
        subscribe: () => () => undefined,
      };
    },
    openQuery: unused,
    connect: async () => undefined,
    disconnect: async () => undefined,
    clearLocalData: async () => undefined,
    waitForFirstSync: async () => undefined,
    refreshQueries: async () => undefined,
    subscribeQuery: () => ({
      unsubscribe: () => undefined,
      waitForFirstSync: async () => undefined,
    }),
    subscribeQueries: unused,
    status: { getSnapshot: () => status, subscribe: () => () => undefined },
    mutationOutcome: unused,
    mutationFeedback: unused,
    listRejections: unused,
    unheardRefusals: unused,
    pendingMutationCount: unused,
    wakeUploads: () => undefined,
    notifyLocalMutation: () => undefined,
    ensurePush: () => undefined,
    openOperation: unused,
    blobs: { put: unused },
    cancelUnacceptedMutation: unused,
    registerMutationDrain: unused,
  };
  return engine;
}

const CLOCKS = {
  time_control: '5+0',
  white_ms: 227_000,
  black_ms: 252_000,
  clock_at_ms: STORY_NOW,
} as const;

const BASE: MultiplayerGame = {
  id: 'story-match',
  white_id: AVERY.id,
  black_id: JORDAN.id,
  fen: connectFourAfter([]),
  pgn: '',
  revision: 0,
  turn: AVERY.id,
  outcome: 'ongoing',
  reason: null,
  ...CLOCKS,
  paused_at_ms: null,
  draw_offer_by: null,
  rematch_offer_by: null,
  rematch_of: null,
  white_rating: '1500',
  black_rating: '1487',
  white_rating_diff: null,
  black_rating_diff: null,
  setup_ready: null,
};

export const MID_GAME = [3, 3, 4, 2, 2, 4];

/** Avery (Red) against Jordan (Yellow), five minutes each, after these drops. */
export function matchAfter(
  moves: readonly number[],
  over: Partial<MultiplayerGame> = {}
): MultiplayerGame {
  return {
    ...BASE,
    fen: connectFourAfter(moves),
    pgn: moves.join(''),
    revision: moves.length,
    turn: moves.length % 2 === 0 ? AVERY.id : JORDAN.id,
    ...over,
  };
}

/** The same match once it ended. */
export function finishedMatch(
  outcome: Exclude<MultiplayerGame['outcome'], 'ongoing'>,
  reason: string,
  over: Partial<MultiplayerGame> = {}
): MultiplayerGame {
  return { ...matchAfter(MID_GAME), ...over, outcome, reason, turn: '' };
}

/** Four people around a Hearts table; it is Jordan's turn to lead. */
export function heartsMatch(
  over: Partial<MultiplayerGame> = {}
): MultiplayerGame {
  return {
    ...BASE,
    fen: HEARTS_ROUND,
    revision: 40,
    turn: JORDAN.id,
    red_id: MORGAN.id,
    blue_id: ROBIN.id,
    red_rating: '1533',
    blue_rating: '1461',
    time_control: 'hearts/play',
    white_ms: null,
    black_ms: null,
    clock_at_ms: null,
    ...over,
  };
}

/** Battleship while both fleets are placed; `ready` lists who has chosen. */
export function setupMatch(ready: string): MultiplayerGame {
  return { ...BASE, fen: FLEET_START, setup_ready: ready };
}

export type LiveMatchArgs = {
  readonly game: MultiplayerGame;
  /** Whose device this is: a seat of the match, or someone watching it. */
  readonly me: string;
  readonly online: boolean;
};

function useStoryMatch(match: LiveMatchArgs) {
  const [game, setGame] = createSignal(match.game);
  const myId = () => match.me;
  const view = useOwnBoard(game);
  const play = async (action: string): Promise<void> => {
    const now = game();
    const played = MATCH_GAMES.turnsForPosition(now.fen)?.play(
      now.fen,
      action,
      now.pgn,
      []
    );
    if (!played) return;
    setGame({
      ...now,
      fen: played.position,
      pgn: played.history,
      revision: now.revision + 1,
      turn: played.turn === 'white' ? now.white_id : now.black_id,
    });
  };
  return {
    game,
    view,
    play,
    shown: useMultiplayerGameView(
      { game, myId, execution: () => undefined },
      view
    ),
    setup: useMultiplayerPrivateSetup(game, myId),
    chooseSetup: async (): Promise<void> => {
      setGame({ ...game(), setup_ready: 'white' });
    },
    gameId: () => MATCH_GAMES.forPosition(game().fen).id,
    stage: () => {
      if (awaitingSetups(game())) return 'setup';
      return game().outcome === 'ongoing' ? 'playing' : 'finished';
    },
  } as const;
}

type StoryMatch = ReturnType<typeof useStoryMatch>;

function matchSetup(model: StoryMatch): MatchmakingScreenViewProps['setup'] {
  return {
    get board() {
      return <MultiplayerSetupBoard game={model.game()} setup={model.setup} />;
    },
    get actions() {
      return (
        <MultiplayerSetupActions
          setup={model.setup}
          onChoose={model.chooseSetup}
        />
      );
    },
    get status() {
      return <SetupStatusLine game={model.game()} setup={model.setup} />;
    },
  };
}

function LiveMatchScreen(props: { readonly match: LiveMatchArgs }) {
  const match = untrack(() => props.match);
  const model = useStoryMatch(match);
  const [boardLine, setBoardLine] = createSignal<string | null>(null);
  const args = storyArgs();
  const commands = { ...storyCommands(), ...model.view };
  const title = () =>
    MATCH_PRESENTATIONS.find((one) => one.id === model.gameId())?.name() ?? '';
  return (
    <GameSubject gameId={model.gameId()}>
      <StoryPlaces
        match={{
          ...args,
          title: title(),
          stage: model.stage(),
          online: match.online,
          game: model.shown(),
          commands,
        }}
        board={(slots) => (
          <MultiplayerBoard
            game={model.game()}
            room={null}
            myId={match.me}
            connected={match.online}
            moving={false}
            syncKey={0}
            arrival={null}
            view={model.view}
            ownSetup={model.setup.own()}
            ownHand={
              model.game().red_id && match.me === AVERY.id ? 'dealt' : null
            }
            preparation={slots.setup}
            feedback={slots.feedback}
            onBoardLine={setBoardLine}
            onMove={model.play}
          />
        )}
        status={
          <MultiplayerGameStatus
            game={model.game()}
            myId={match.me}
            boardLine={boardLine()}
          />
        }
        setup={matchSetup(model)}
        result={
          model.game().outcome === 'ongoing'
            ? undefined
            : multiplayerResultShown(model.game(), match.me)
        }
      />
    </GameSubject>
  );
}

/** What the synced parts of matchmaking read, over the players' profiles. */
export function MatchProviders(props: {
  readonly online?: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = storyEngine(untrack(() => props.online) !== false);
  let ids = 0;
  return (
    <IdProvider createId={() => `story-${String(++ids)}`} random={() => 0.5}>
      <ModerationProvider rules={shippedModerationRules()}>
        <SyncEngineProvider value={engine}>
          <TurnGamesProvider
            rules={MATCH_GAMES}
            presentations={MATCH_PRESENTATIONS}
          >
            {props.children}
          </TurnGamesProvider>
        </SyncEngineProvider>
      </ModerationProvider>
    </IdProvider>
  );
}

/** A matched game as its synced row says it stands, on one person's device. */
export function LiveMatch(props: LiveMatchArgs): JSX.Element {
  return (
    <MatchProviders online={props.online}>
      <LiveMatchScreen match={props} />
    </MatchProviders>
  );
}
