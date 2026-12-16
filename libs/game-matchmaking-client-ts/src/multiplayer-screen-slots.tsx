import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import type { usePlayNavigation } from '@libs/spaces-client-ts/game-stage-back';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GameArrival } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  MatchmakingConfirmView,
  MatchmakingPlayView,
  type MatchmakingScreenViewProps,
  MatchmakingSetupView,
} from './matchmaking-screen-view';
import { MultiplayerBoard, MultiplayerGameStatus } from './multiplayer-board';
import {
  MultiplayerSetupActions,
  MultiplayerSetupBoard,
  SetupStatusLine,
} from './multiplayer-private-setup';
import {
  useClockCountdown,
  useLowOnTime,
  useLowOnTimeWarning,
} from './use-low-on-time';
import { type SimulationReport, useRatingChangeCue } from './use-matched-cues';
import type { useMultiplayerControls } from './use-multiplayer-controls';
import type { useMultiplayerData } from './use-multiplayer-data';
import type { useMultiplayerHand } from './use-multiplayer-hand';
import type { useMultiplayerPrivateSetup } from './use-multiplayer-private-setup';
import type { OwnBoard } from './use-own-board';

export type MultiplayerScreenProps = {
  readonly title: string;
  readonly data: ReturnType<typeof useMultiplayerData>;
  readonly controls: ReturnType<typeof useMultiplayerControls>;
  readonly view: OwnBoard;
  readonly onLeave: () => void;
  readonly onBackFromBoard: (personal: boolean) => void;
};

export function LowOnTimeWarning(props: {
  readonly game: MultiplayerGame;
  readonly myId: string;
}): JSX.Element {
  const low = useLowOnTime(() => props.game);
  useLowOnTimeWarning({
    game: () => props.game,
    myId: () => props.myId,
    low,
  });
  useClockCountdown({
    game: () => props.game,
    myId: () => props.myId,
  });
  useRatingChangeCue({
    game: () => props.game,
    myId: () => props.myId,
  });
  return null;
}

export function MatchBoard(
  props: {
    readonly match: Pick<MultiplayerScreenProps, 'data' | 'controls' | 'view'>;
  } & {
    readonly preparation: JSX.Element;
    readonly feedback?: JSX.Element;
    readonly hand: ReturnType<typeof useMultiplayerHand>;
    readonly setup: ReturnType<typeof useMultiplayerPrivateSetup>;
    readonly onBoardLine: (line: string | null) => void;
    readonly onSimulation: (report: SimulationReport) => void;
    readonly arrival: GameArrival | null;
    readonly suggested?: string | null | undefined;
  }
): JSX.Element {
  const sync = useSyncEngine();
  const rules = useTurnGames();
  const settled = (game: MultiplayerGame): boolean => {
    const needsHand = rules.turnsForPosition(game.fen)?.hands !== undefined;
    const needsSetup = rules.forPosition(game.fen).setup !== undefined;
    return (
      (!needsHand || !props.hand.isLoading()) &&
      (!needsSetup || !props.setup.isLoading())
    );
  };
  return (
    <Show when={props.match.data.game()}>
      {(game) => (
        <Show when={settled(game())} fallback={<Loading scope="page" />}>
          <MultiplayerBoard
            ownSetup={props.setup.own()}
            ownHand={props.hand.hand()}
            game={game()}
            room={props.match.data.room()}
            myId={props.match.data.myId()}
            connected={sync.status().online}
            moving={props.match.controls.moving()}
            syncKey={props.match.controls.boardSync()}
            arrival={props.arrival}
            view={props.match.view}
            preparation={props.preparation}
            feedback={props.feedback}
            onBoardLine={props.onBoardLine}
            onSimulation={props.onSimulation}
            onMove={props.match.controls.play}
            suggested={props.suggested}
          />
        </Show>
      )}
    </Show>
  );
}

export function MatchStatus(
  props: Pick<MultiplayerScreenProps, 'data'> & {
    readonly boardLine: string | null;
  }
): JSX.Element {
  return (
    <Show when={props.data.game()}>
      {(game) => (
        <MultiplayerGameStatus
          game={game()}
          myId={props.data.myId()}
          boardLine={props.boardLine}
        />
      )}
    </Show>
  );
}

export function setupSlots(
  data: MultiplayerScreenProps['data'],
  setup: ReturnType<typeof useMultiplayerPrivateSetup>,
  controls: MultiplayerScreenProps['controls']
): MatchmakingScreenViewProps['setup'] {
  return {
    get pending() {
      return setup.isLoading();
    },
    get board() {
      return (
        <Show when={data.game()}>
          {(game) => <MultiplayerSetupBoard game={game()} setup={setup} />}
        </Show>
      );
    },
    get actions() {
      return (
        <MultiplayerSetupActions
          setup={setup}
          onChoose={controls.chooseSetup}
        />
      );
    },
    get status() {
      return (
        <Show when={data.game()}>
          {(game) => <SetupStatusLine game={game()} setup={setup} />}
        </Show>
      );
    },
  };
}

export function MatchmakingScreens(
  props: MatchmakingScreenViewProps & {
    readonly navigation: ReturnType<typeof usePlayNavigation>;
  }
): JSX.Element {
  return (
    <>
      <ModeScreens
        navigation={props.navigation}
        setup={() => <MatchmakingSetupView match={props} />}
        play={() => <MatchmakingPlayView match={props} />}
      />
      <MatchmakingConfirmView match={props} />
    </>
  );
}
