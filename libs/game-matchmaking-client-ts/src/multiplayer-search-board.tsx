import {
  type MatchmakingStatsResult,
  matchmakingStats,
} from '@libs/game-matchmaking-shared-ts/matchmaking-stats-query';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import {
  drawRegion,
  queryRegion,
} from '@pkgs/sync-engine-client-ts/query-region';
import {
  useGamePresentation,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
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

type SearchBoardField =
  | 'square-grid'
  | 'card-table'
  | 'board-and-rack'
  | 'board-and-reserves';

export type MultiplayerSearchBoard = {
  readonly field?: SearchBoardField | undefined;
  readonly board: JSX.Element;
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

function useSearchBoardPreview(
  rawTimeControl: Accessor<string | null | undefined>,
  active: Accessor<boolean>
): Accessor<MultiplayerSearchBoard | undefined> {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  return createMemo<MultiplayerSearchBoard | undefined>(() => {
    if (!active()) return undefined;
    const game = rules.forControl(rawTimeControl() ?? '');
    const initial = game.initial();
    const shown = presentation(initial);
    return {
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
}) {
  const [stats, setStats] = createSignal<MatchmakingStatsResult | null>(null);
  const board = useSearchBoardPreview(args.rawTimeControl, args.active);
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
  return { board, stats, watcher };
}
