import { useLingui } from '@platform/lingui-solid-client/macro';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { multiplayerSides } from '@product/game-matchmaking-shared/multiplayer-roster';
import { SetupDecision } from '@product/game-ui-client/game-subject';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { dynamicComponent, Show } from 'solid-js';
import type { MultiplayerPrivateSetup } from './use-multiplayer-private-setup';

type SetupProps = {
  readonly game: MultiplayerGame;
  readonly setup: MultiplayerPrivateSetup;
};

export function MultiplayerSetupBoard(props: SetupProps): JSX.Element {
  const presentation = useGamePresentation();
  const sync = useSyncEngine();
  const SetupBoard = dynamicComponent(
    () => presentation(props.game.fen).SetupBoard
  );
  return (
    <Show
      when={props.setup.choosing() && presentation(props.game.fen).SetupBoard}
    >
      <SetupBoard
        setup={props.setup.draft()}
        position={props.game.fen}
        side={props.setup.side() ?? 'white'}
        locked={!sync.status().online}
        onChange={(next: string) => props.setup.arrange(next)}
        testId="multiplayer-setup"
      />
    </Show>
  );
}

export function MultiplayerSetupActions(props: {
  readonly setup: MultiplayerPrivateSetup;
  readonly onChoose: (setup: string) => Promise<void>;
}): JSX.Element {
  const sync = useSyncEngine();
  return (
    <Show when={props.setup.choosing()}>
      <SetupDecision
        task="commit"
        offline={!sync.status().online}
        complete={props.setup.complete()}
        randomize={() => props.setup.random()}
        choose={() => props.setup.choose(props.setup.draft(), props.onChoose)}
      />
    </Show>
  );
}

export function SetupStatusLine(props: {
  readonly game: MultiplayerGame;
  readonly setup: Pick<MultiplayerPrivateSetup, 'ready' | 'complete'> & {
    readonly side: () => ReturnType<MultiplayerPrivateSetup['side']>;
  };
}): JSX.Element {
  const { t } = useLingui();
  const paired = () => multiplayerSides(props.game).length === 2;
  const allReady = () =>
    multiplayerSides(props.game).every((which) => props.setup.ready(which));
  function words(): string {
    const side = props.setup.side();
    if (side === null) return t`Watching players set up.`;
    if (!props.setup.ready(side))
      return props.setup.complete()
        ? t`Your private setup is complete.`
        : t`Your private setup is incomplete.`;
    if (!allReady())
      return paired()
        ? t`Ready. Waiting for your opponent.`
        : t`Ready. Waiting for other players.`;
    return paired() ? t`Both players are ready.` : t`All players are ready.`;
  }
  return (
    <Narrative
      purpose="instruction"
      update="event"
      liveValue
      dataSet={{ testid: 'multiplayer-setup-status' }}
    >
      {words()}
    </Narrative>
  );
}
