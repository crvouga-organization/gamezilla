import { nearbyClock } from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import {
  type MatchmakingStatsResult,
  matchmakingStats,
} from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import { PRACTICE_SIDE } from '@libs/game-matchmaking-search-shared-ts/waiting-practice';
import { t } from '@lingui/core/macro';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import {
  drawRegion,
  queryRegion,
} from '@pkgs/sync-engine-client-ts/query-region';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GameFrameBoardProps } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  dynamicComponent,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { MultiplayerFrameBoard } from './multiplayer-frame-board';
import { timeControlText } from './time-control-name';
import { type PracticeModel, useWaitingPractice } from './use-waiting-practice';
import { type WaitingHelp, waitingCrowd } from './waiting-help-view';

type SearchBoardField =
  | 'square-grid'
  | 'card-table'
  | 'board-and-rack'
  | 'board-and-reserves';

export type MultiplayerSearchBoard = {
  readonly field?: SearchBoardField | undefined;
  readonly board: JSX.Element;
  readonly live?: boolean | undefined;
};

function SearchFrameBoard(props: {
  readonly game: GamePresentation<JSX.Element>;
  readonly position: string;
}): JSX.Element {
  const session = createMemo(() => {
    const current = props.game.frame;
    return untrack(() =>
      current.createBoard({
        get position() {
          return props.position;
        },
        lastAction: null,
        orientation: 'white',
        interactive: false,
        sound: false,
        syncKey: 0,
        arrival: null,
        testId: 'multiplayer-search-board',
        setup: null,
        hand: null,
        committed: [],
        commitment: null,
        drawToAnswer: false,
        viewer: null,
        seats: [],
        onAction: () => undefined,
      })
    );
  });
  const Board = dynamicComponent(() => session().Board);
  return <Board />;
}

function PracticeFrameBoard(props: {
  readonly game: GamePresentation<JSX.Element>;
  readonly initial: string;
  readonly practice: PracticeModel;
}): JSX.Element {
  const rules = useTurnGames();
  const board: GameFrameBoardProps = {
    get position() {
      return props.practice.game()?.position ?? props.initial;
    },
    get lastAction() {
      return props.practice.game()?.lastAction ?? null;
    },
    orientation: PRACTICE_SIDE,
    get interactive() {
      return props.practice.standing() === 'mine';
    },
    get syncKey() {
      return props.practice.syncKey();
    },
    arrival: null,
    testId: 'multiplayer-practice-board',
    setup: null,
    get hand() {
      return props.practice.hand();
    },
    committed: [],
    commitment: null,
    drawToAnswer: false,
    viewer: PRACTICE_SIDE,
    get seats() {
      return gameSides(rules.forPosition(props.initial)).map((side) => ({
        side,
        name: side === PRACTICE_SIDE ? undefined : t`Computer`,
      }));
    },
    onAction: (action) => {
      props.practice.play(action);
    },
  };
  return <MultiplayerFrameBoard game={props.game} board={board} />;
}

function useSearchBoardPreview(
  rawTimeControl: Accessor<string | null | undefined>,
  active: Accessor<boolean>,
  practice: PracticeModel
): Accessor<MultiplayerSearchBoard | undefined> {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const practicing = createMemo(() => practice.game() !== null);
  return createMemo<MultiplayerSearchBoard | undefined>(() => {
    if (!active()) return undefined;
    const game = rules.forControl(rawTimeControl() ?? '');
    const initial = game.initial();
    const shown = presentation(initial);
    return practicing()
      ? {
          field: shown.frame.playfield,
          board: (
            <PracticeFrameBoard
              game={shown}
              initial={initial}
              practice={practice}
            />
          ),
          live: true,
        }
      : {
          field: shown.frame.playfield,
          board: <SearchFrameBoard game={shown} position={initial} />,
        };
  });
}

function StatsSubscription(props: {
  readonly gameId: string;
  readonly timeControl: string | null;
  readonly onChange: (stats: MatchmakingStatsResult | null) => void;
}): JSX.Element {
  const state = createQuery(matchmakingStats, () => ({
    gameId: props.gameId,
    timeControl: props.timeControl,
  }));
  const region = createMemo(() => queryRegion(state(), (value) => value));
  createEffect(
    () =>
      drawRegion(region(), {
        reading: () => null,
        notDownloaded: () => null,
        denied: () => null,
        ready: (current) => current.values,
      }),
    (next) => {
      props.onChange(next);
    }
  );
  onCleanup(() => props.onChange(null));
  return null;
}

export function useMatchmakingSearchExtras(args: {
  readonly active: Accessor<boolean>;
  readonly gameId: Accessor<string | null>;
  readonly rawTimeControl: Accessor<string | null | undefined>;
  readonly searchId: Accessor<string | null>;
  readonly own: Accessor<boolean>;
  readonly searchAt: (timeControl: string) => Promise<void>;
}) {
  const [stats, setStats] = createSignal<MatchmakingStatsResult | null>(null);
  const practice = useWaitingPractice(() => {
    const id = args.searchId();
    const control = args.rawTimeControl();
    return args.active() && args.own() && id !== null && control
      ? { id, control }
      : null;
  });
  const board = useSearchBoardPreview(
    args.rawTimeControl,
    args.active,
    practice
  );
  const help = createMemo<WaitingHelp | undefined>(() => {
    if (!args.active() || !args.own()) return undefined;
    const nearby = nearbyClock(
      args.rawTimeControl(),
      stats()?.searchingAt ?? []
    );
    return {
      practice: practice.offered()
        ? {
            standing: practice.standing(),
            start: practice.start,
            stop: practice.stop,
          }
        : undefined,
      otherClock:
        nearby === null
          ? undefined
          : {
              name: timeControlText(nearby.timeControl),
              searching: nearby.searching,
              choose: () => args.searchAt(nearby.timeControl),
            },
    };
  });
  const crowd = () => waitingCrowd(stats(), args.rawTimeControl() ?? null);
  const watcher = (): JSX.Element => (
    <Show when={args.active() ? args.gameId() : null}>
      {(gameId) => (
        <StatsSubscription
          gameId={gameId()}
          timeControl={args.rawTimeControl() ?? null}
          onChange={setStats}
        />
      )}
    </Show>
  );
  return { board, stats, watcher, help, crowd };
}
