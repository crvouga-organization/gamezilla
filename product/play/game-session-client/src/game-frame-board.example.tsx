import { GameSubject } from '@product/game-ui-client/game-subject';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';
import { createSignal, merge, Show } from 'solid-js';
import { ConnectFourStoryBoard } from './connect-four-story-board.example';
import { FRAME_NO_PLAY } from './game-frame-empty';
import { recordReviewing } from './game-frame-moves-view';
import {
  AVERY,
  BOT,
  playSeat,
  record,
  status,
  WON_LINE,
  WON_MOVES,
} from './game-frame-story.example';
import type { FrameTable } from './game-frame-view-types';
import type { GameSessionScreenViewProps } from './game-session-screen-view';
import {
  PlayBotsScreenView,
  PlayFriendScreenView,
} from './session-screen-view';

type Opponent = 'vs-human' | 'vs-bot';

export function FrameStory(props: {
  readonly session: GameSessionScreenViewProps;
  readonly mode?: Opponent | undefined;
  readonly stage?: Partial<GameSessionScreenViewProps>;
  readonly changes?: Partial<GameSessionScreenViewProps>;
  readonly gameId?: string | undefined;
}): JSX.Element {
  const session = merge(
    () => props.session,
    () => props.stage ?? {},
    () => props.changes ?? {}
  );
  return (
    <GameSubject gameId={props.gameId ?? games.connectFour}>
      <Show
        when={props.mode === 'vs-bot'}
        fallback={<PlayFriendScreenView {...session} />}
      >
        <PlayBotsScreenView {...session} />
      </Show>
    </GameSubject>
  );
}

function connectionAllowsDrop(args: GameSessionScreenViewProps): boolean {
  return args.connection === 'online' || args.connection === 'offline-local';
}

function viewerDecides(args: GameSessionScreenViewProps): boolean {
  const near = args.table.near;
  return (
    args.viewerSide !== null &&
    near?.side === args.viewerSide &&
    near.deciding &&
    !near.standIn
  );
}

function boardInteractive(args: GameSessionScreenViewProps): boolean {
  return (
    args.phase === 'active' &&
    !args.stopped &&
    connectionAllowsDrop(args) &&
    !args.status?.sending &&
    !recordReviewing(args.record) &&
    viewerDecides(args)
  );
}

export function onBoard(moves: readonly number[], mode?: Opponent) {
  return (args: GameSessionScreenViewProps) => (
    <FrameStory
      session={args}
      mode={mode}
      changes={{
        get board() {
          return (
            <ConnectFourStoryBoard
              moves={moves}
              interactive={boardInteractive(args) && !args.table.near?.choosing}
              winning={moves === WON_MOVES ? WON_LINE : undefined}
              drawOffered={args.play.canAnswerDraw}
            />
          );
        },
      }}
    />
  );
}

function reviewedRecord(
  args: GameSessionScreenViewProps,
  drops: readonly number[],
  ply: number
): GameSessionScreenViewProps['record'] {
  if (args.record === null) return null;
  const played = record(drops.map((column) => String(column + 1)));
  return {
    ...args.record,
    moves: played.moves,
    movers: played.movers,
    displayedPly: ply,
  };
}

function reviewedStatus(
  args: GameSessionScreenViewProps,
  ownTurn: boolean
): GameSessionScreenViewProps['status'] {
  if (args.status === null) return null;
  return {
    ...args.status,
    description: ownTurn ? 'Red circle to move.' : 'Yellow diamond to move.',
    actor: ownTurn ? 'viewer' : 'none',
  };
}

function reviewedTable(table: FrameTable, ownTurn: boolean): FrameTable {
  return {
    ...table,
    near: table.near === null ? null : { ...table.near, deciding: ownTurn },
    others: table.others.map((seat) => ({ ...seat, deciding: !ownTurn })),
  };
}

export function onReview(all: readonly number[]) {
  return (args: GameSessionScreenViewProps) => {
    const [drops, setDrops] = createSignal<readonly number[]>(all);
    const [ply, setPly] = createSignal(args.record?.displayedPly ?? all.length);
    const live = (): boolean => ply() === drops().length;
    const ownTurn = (): boolean => drops().length % 2 === 0;
    return (
      <FrameStory
        session={args}
        changes={{
          get record() {
            return reviewedRecord(args, drops(), ply());
          },
          get status() {
            return args.phase === 'active'
              ? reviewedStatus(args, ownTurn())
              : args.status;
          },
          get table() {
            return args.phase === 'active'
              ? reviewedTable(args.table, ownTurn())
              : args.table;
          },
          onSeek: (next) => {
            args.onSeek(next);
            if (next >= 0 && next <= drops().length) setPly(next);
          },
          get onReturnLive() {
            return () => {
              args.onReturnLive();
              setPly(drops().length);
            };
          },
          get board() {
            return (
              <ConnectFourStoryBoard
                moves={drops().slice(0, ply())}
                winning={all === WON_MOVES && live() ? WON_LINE : undefined}
                interactive={args.phase === 'active' && live() && ownTurn()}
                onDrop={(column) => {
                  const played = [...drops(), column];
                  setDrops(played);
                  setPly(played.length);
                }}
              />
            );
          },
        }}
      />
    );
  };
}

export function playAgainStory(args: GameSessionScreenViewProps): JSX.Element {
  const [started, setStarted] = createSignal(false);
  return (
    <FrameStory
      session={args}
      mode="vs-bot"
      changes={{
        get phase() {
          return started() ? 'active' : 'completed';
        },
        get result() {
          return started() ? null : args.result;
        },
        get play() {
          return started()
            ? { ...FRAME_NO_PLAY, canResign: true }
            : FRAME_NO_PLAY;
        },
        get status() {
          return started() ? status() : args.status;
        },
        get record() {
          return started() ? record([]) : args.record;
        },
        get table(): FrameTable {
          return {
            shape: 'strip',
            near: playSeat(AVERY, { deciding: started() }),
            others: [playSeat(BOT)],
          };
        },
        onChoose: async (input) => {
          await args.onChoose(input);
          if (input.operation === 'rematch') setStarted(true);
        },
        get board() {
          return (
            <ConnectFourStoryBoard
              interactive={started()}
              moves={started() ? [] : WON_MOVES}
            />
          );
        },
      }}
    />
  );
}
