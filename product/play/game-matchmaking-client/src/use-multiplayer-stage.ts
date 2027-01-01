import { gameSides } from '@platform/turn-game-shared/game-rules';
import { awaitingSetups } from '@product/game-matchmaking-shared/game-state';
import {
  type PlayStakes,
  stakesOf,
} from '@product/game-matchmaking-shared/match-choice';
import { DRAWN_BY_ABSENCE } from '@product/game-matchmaking-shared/match-presence';
import { computerPlays } from '@product/game-matchmaking-shared/match-turn-limit';
import { multiplayerSides } from '@product/game-matchmaking-shared/multiplayer-roster';
import { useTurnGames } from '@product/turn-game-client/turn-games-context';
import { type Accessor, createMemo, createSignal } from 'solid-js';
import type { MultiplayerFindChoice } from './matchmaking-home-view';
import type { MultiplayerConfirm } from './multiplayer-game-view';
import type { MultiplayerRatingView } from './multiplayer-ratings';
import type { MultiplayerControlsModel } from './use-multiplayer-controls';
import type { MultiplayerData } from './use-multiplayer-data';
import { usePreferredClock } from './use-preferred-clock';
import { usePreferredStakes } from './use-preferred-stakes';
import { useProfileMatchGame } from './use-profile-match-game';

export type MultiplayerStage =
  | 'loading'
  | 'unavailable'
  | 'denied'
  | 'idle'
  | 'searching'
  | 'setup'
  | 'playing'
  | 'finished';

export type MultiplayerStanding = {
  readonly denied: boolean;
  readonly loading: boolean;
  readonly game: {
    readonly ongoing: boolean;
    readonly awaitingSetups: boolean;
    readonly seatLeft?: boolean;
  } | null;
  readonly searching: boolean;
  readonly mayFind: boolean;
};

export function multiplayerStageOf(
  standing: MultiplayerStanding
): MultiplayerStage {
  if (standing.denied) return 'denied';
  if (standing.game?.seatLeft === true && standing.searching)
    return 'searching';
  if (standing.game?.ongoing === true)
    return standing.game.awaitingSetups ? 'setup' : 'playing';
  if (standing.searching) return 'searching';
  if (standing.game !== null) return 'finished';
  if (standing.loading) return 'loading';
  return standing.mayFind ? 'idle' : 'unavailable';
}

export function multiplayerPlaying(stage: MultiplayerStage): boolean {
  return (
    stage === 'searching' ||
    stage === 'setup' ||
    stage === 'playing' ||
    stage === 'finished'
  );
}

export function useMultiplayerStage(
  data: MultiplayerData,
  denied: Accessor<boolean>,
  pending: Accessor<boolean>
): Accessor<MultiplayerStage> {
  const rules = useTurnGames();
  return createMemo(() => {
    if (pending()) return 'loading';
    const game = data.game();
    return multiplayerStageOf({
      denied: denied(),
      loading: data.loading(),
      game:
        game === null
          ? null
          : {
              ongoing: game.outcome === 'ongoing',
              seatLeft:
                game.outcome === 'ongoing' && computerPlays(game, data.myId()),
              awaitingSetups:
                rules.forPosition(game.fen).setup !== undefined &&
                awaitingSetups(game),
            },
      searching: data.search()?.standing === 'waiting',
      mayFind: data.participant() || data.seeksForSpace(),
    });
  });
}

export function useMultiplayerFind(
  data: MultiplayerData,
  ratings: Accessor<readonly MultiplayerRatingView[]>
) {
  const rules = useTurnGames();
  const describeGame = useProfileMatchGame();
  const clocks = createMemo(() => {
    const match = rules.capability(data.gameId(), 'matchmaking');
    return match?.clockChoices ? match : undefined;
  });
  const timed = () => clocks() !== undefined;
  const { timeControl, choose, hydrated } = usePreferredClock(
    data,
    timed,
    clocks
  );
  const preferred = usePreferredStakes(data, ratings);
  const find = createMemo(
    (): MultiplayerFindChoice => ({
      modeName: describeGame(data.gameId()).modeName,
      presets: clocks()?.presets,
      players: gameSides(rules.byId(data.gameId())).length,
      timed: timed(),
      turnSeconds: rules.capability(data.gameId(), 'matchmaking')?.turnLimit
        ?.seconds,
      customIncrement: clocks()?.customIncrement,
      timeControl: timeControl(),
      stakes: preferred.stakes(),
      fresh: data.current() === null && data.search() === null,
    })
  );
  return {
    find,
    choose,
    chooseStakes: preferred.choose,
    hydrated: () => hydrated() && preferred.hydrated(),
  };
}

export function multiplayerFindActions(
  controls: MultiplayerControlsModel,
  finding: ReturnType<typeof useMultiplayerFind>,
  onManualChoice?: () => void
) {
  return {
    chooseTimeControl: (timeControl: string) => {
      onManualChoice?.();
      controls.clearError();
      finding.choose(timeControl);
    },
    chooseStakes: (stakes: PlayStakes) => {
      onManualChoice?.();
      controls.clearError();
      finding.chooseStakes(stakes);
    },
    find: (choice: string | undefined) => {
      onManualChoice?.();
      return controls.begin(choice, stakesOf(finding.find()));
    },
  };
}

const ENDED_BY: Record<MultiplayerConfirm, readonly string[]> = {
  abort: ['abort'],
  resign: ['resignation', 'participant withdrew'],
  'claim-draw': [DRAWN_BY_ABSENCE],
};

export function useMultiplayerConfirm(
  data: MultiplayerData,
  controls: MultiplayerControlsModel,
  offered: (kind: MultiplayerConfirm) => boolean
) {
  const [choice, setChoice] = createSignal<{
    id: string;
    kind: MultiplayerConfirm;
    submitted: boolean;
  } | null>(null);
  const confirming = () => {
    const selected = choice();
    if (!selected || selected.id !== data.game()?.id) return null;
    if (selected.submitted && data.game()?.outcome !== 'ongoing') {
      const reason = data.game()?.reason;
      return ENDED_BY[selected.kind].includes(reason ?? '')
        ? selected.kind
        : null;
    }
    return offered(selected.kind) ? selected.kind : null;
  };
  return {
    confirming,
    open: (kind: MultiplayerConfirm): void => {
      const game = data.game();
      if (!game) return;
      setChoice({ id: game.id, kind, submitted: false });
    },
    close: (): void => {
      setChoice(null);
    },
    manyPlayers: (): boolean => {
      const game = data.game();
      return game !== null && multiplayerSides(game).length > 2;
    },
    run: async () => {
      const kind = confirming();
      const id = data.rawGame()?.id;
      if (!kind || !id || id !== choice()?.id) return;
      setChoice({ id, kind, submitted: true });
      if (kind === 'abort') await controls.abort();
      else if (kind === 'claim-draw') await controls.claimDraw();
      else await controls.resign();
    },
  };
}
