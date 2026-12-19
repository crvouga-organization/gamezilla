import { awaitingSetups } from '@libs/game-matchmaking-shared-ts/game-state';
import { SHARED_MATCHMAKING_SCREEN } from '@libs/game-matchmaking-shared-ts/multiplayer-link';
import { multiplayerSides } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { useGameLaunch } from '@libs/spaces-client-ts/game-setup-mode';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { gameSides } from '@pkgs/turn-game-shared-ts/game-rules';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  untrack,
} from 'solid-js';
import type { MultiplayerFindChoice } from './matchmaking-home-view';
import type { MultiplayerConfirm } from './multiplayer-game-view';
import type { MultiplayerControlsModel } from './use-multiplayer-controls';
import type { MultiplayerData } from './use-multiplayer-data';
import { usePreferredClock } from './use-preferred-clock';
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
  } | null;
  readonly searching: boolean;
  readonly mayFind: boolean;
};

export function multiplayerStageOf(
  standing: MultiplayerStanding
): MultiplayerStage {
  if (standing.denied) return 'denied';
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
              awaitingSetups:
                rules.forPosition(game.fen).setup !== undefined &&
                awaitingSetups(game),
            },
      searching: data.search()?.standing === 'waiting',
      mayFind: data.participant() || data.seeksForSpace(),
    });
  });
}

export function useMultiplayerFind(data: MultiplayerData) {
  const rules = useTurnGames();
  const describeGame = useProfileMatchGame();
  const timed = () =>
    rules.capability(data.gameId(), 'matchmaking')?.clockChoices === true;
  const { timeControl, choose, hydrated } = usePreferredClock(data, timed);
  const find = createMemo(
    (): MultiplayerFindChoice => ({
      modeName: describeGame(data.gameId()).modeName,
      players: gameSides(rules.byId(data.gameId())).length,
      timed: timed(),
      timeControl: timeControl(),
      fresh: data.current() === null && data.search() === null,
    })
  );
  return { find, choose, hydrated };
}

export function useMultiplayerConfirm(
  data: MultiplayerData,
  controls: MultiplayerControlsModel,
  leaveAction: Accessor<MultiplayerConfirm | null>
) {
  const [choice, setChoice] = createSignal<{
    id: string;
    kind: MultiplayerConfirm;
  } | null>(null);
  const confirming = () => {
    const selected = choice();
    if (!selected || selected.id !== data.game()?.id) return null;
    const offered = leaveAction();
    return offered === null || offered === selected.kind ? selected.kind : null;
  };
  return {
    confirming,
    open: (kind: MultiplayerConfirm): void => {
      const game = data.game();
      if (!game) return;
      setChoice({ id: game.id, kind });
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
      if (kind === 'abort') await controls.abort();
      else await controls.resign();
    },
  };
}

type MenuSearchStep = 'skip' | 'wait' | 'find';

function menuSearchHeld(facts: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly checking: boolean;
  readonly online: boolean;
}): boolean {
  return !facts.requested || facts.readOnly || facts.checking || !facts.online;
}

function menuSearchStep(facts: {
  readonly requested: boolean;
  readonly readOnly: boolean;
  readonly checking: boolean;
  readonly online: boolean;
  readonly stage: MultiplayerStage;
  readonly seeks: boolean;
  readonly returnInstead: boolean;
  readonly loading: boolean;
  readonly hydrated: boolean;
}): MenuSearchStep {
  if (menuSearchHeld(facts)) return 'skip';
  if (facts.stage === 'loading') return 'wait';
  if (facts.stage !== 'idle' || !facts.seeks || facts.returnInstead)
    return 'skip';
  return facts.loading || !facts.hydrated ? 'wait' : 'find';
}

export function useMenuSearch(
  props: { data: MultiplayerData; controls: MultiplayerControlsModel },
  screen: {
    stage: Accessor<MultiplayerStage>;
    finding: ReturnType<typeof useMultiplayerFind>;
  }
) {
  const device = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const [requested, setRequested] = createSignal(
    useGameLaunch(SHARED_MATCHMAKING_SCREEN) === 'play'
  );
  createEffect(
    () =>
      menuSearchStep({
        requested: requested(),
        readOnly: device?.readOnly === true,
        checking: device?.checking === true,
        online: sync.status().online,
        stage: screen.stage(),
        seeks: props.data.seeksForSpace(),
        returnInstead: props.controls.returnInstead() !== null,
        loading: props.controls.loading(),
        hydrated: screen.finding.hydrated(),
      }),
    (action) => {
      if (action === 'wait' || !untrack(requested)) return;
      setRequested(false);
      if (action !== 'find') return;
      const choice = untrack(screen.finding.find);
      void untrack(() =>
        props.controls.begin(choice.timed ? choice.timeControl : undefined)
      ).catch(() => undefined);
    }
  );
  return requested;
}
