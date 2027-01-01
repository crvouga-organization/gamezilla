import { createSteadyEffect } from '@platform/clock-client/steady';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  drawRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import {
  matchPresetPosition,
  offeredMatchChoices,
  type PlayStakes,
} from '@product/game-matchmaking-shared/match-choice';
import {
  type MatchmakingStatsResult,
  matchmakingStats,
} from '@product/game-matchmaking-shared/profile-match-queries';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  dynamicComponent,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { nearbyClock } from './nearby-clock';
import { timeControlText } from './time-control-name';
import {
  SLOW_SEARCH_SECONDS,
  type WaitingHelp,
  waitingCrowd,
} from './waiting-help-view';

type SearchBoardField =
  | 'square-grid'
  | 'card-table'
  | 'board-and-rack'
  | 'board-and-reserves'
  | 'arena';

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
    const control = rawTimeControl();
    if (!control) return undefined;
    const initial =
      matchPresetPosition(rules, control) ??
      rules.forControl(control).initial();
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
  readonly stakes: PlayStakes;
  readonly onChange: (stats: MatchmakingStatsResult | null) => void;
}): JSX.Element {
  const state = createQuery(matchmakingStats, () => ({
    gameId: props.gameId,
    timeControl: props.timeControl,
    stakes: props.stakes,
  }));
  const region = createMemo(() => queryRegion(state(), (value) => value));
  createSteadyEffect(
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

type SearchArgs = {
  readonly active: Accessor<boolean>;
  readonly gameId: Accessor<string | null>;
  readonly rawTimeControl: Accessor<string | null | undefined>;
  readonly own: Accessor<boolean>;
  readonly stakes: Accessor<PlayStakes>;
  readonly waitedSeconds: Accessor<number>;
  readonly searchAt: (timeControl: string, stakes: PlayStakes) => Promise<void>;
};

function useWaitingHelp(
  args: SearchArgs,
  stats: Accessor<MatchmakingStatsResult | null>
) {
  const rules = useTurnGames();
  const gameId = createMemo(() =>
    args.active() && args.own() ? args.gameId() : null
  );
  const offered = createMemo(() =>
    gameId() ? new Set(offeredMatchChoices(rules).map(({ id }) => id)) : null
  );
  return createMemo<WaitingHelp | undefined>(() => {
    const control = args.rawTimeControl();
    const choices = offered();
    if (
      !control ||
      !choices?.has(control) ||
      rules.forControl(control).id !== gameId()
    )
      return undefined;
    const position = matchPresetPosition(rules, control);
    const nearby = nearbyClock(
      control,
      (stats()?.searchingAt ?? []).filter(
        ({ timeControl }) =>
          choices.has(timeControl) &&
          matchPresetPosition(rules, timeControl) === position
      )
    );
    const stakes = args.stakes();
    const other = stakes === 'rated' ? 'casual' : 'rated';
    const searching = stats()?.otherStakesSearching ?? 0;
    return {
      otherStakes:
        searching > 0 || args.waitedSeconds() >= SLOW_SEARCH_SECONDS
          ? {
              stakes: other,
              searching,
              choose: () => args.searchAt(control, other),
            }
          : undefined,
      otherClock:
        nearby === null
          ? undefined
          : {
              name: timeControlText(nearby.timeControl),
              searching: nearby.searching,
              choose: () => args.searchAt(nearby.timeControl, stakes),
            },
    };
  });
}

export function useMatchmakingSearchExtras(args: SearchArgs) {
  const [stats, setStats] = createSignal<MatchmakingStatsResult | null>(null);
  const board = useSearchBoardPreview(args.rawTimeControl, args.active);
  const help = useWaitingHelp(args, stats);
  const crowd = () => waitingCrowd(stats(), args.rawTimeControl() ?? null);
  // Use the existing search clock. Instant pairings never need queue stats.
  const watcher = (): JSX.Element => (
    <Show
      when={args.active() && args.waitedSeconds() >= 1 ? args.gameId() : null}
    >
      {(gameId) => (
        <StatsSubscription
          gameId={gameId()}
          timeControl={args.rawTimeControl() ?? null}
          stakes={args.stakes()}
          onChange={setStats}
        />
      )}
    </Show>
  );
  return { board, stats, watcher, help, crowd };
}
