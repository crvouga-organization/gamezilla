import { Trans } from '@platform/lingui-solid-client/macro';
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

function SetupCompleteness(props: {
  readonly setup: MultiplayerPrivateSetup;
}): JSX.Element {
  return (
    <Show
      when={props.setup.complete()}
      fallback={<Trans>Your private setup is incomplete.</Trans>}
    >
      <Trans>Your private setup is complete.</Trans>
    </Show>
  );
}

export function SetupStatusLine(props: {
  readonly game: MultiplayerGame;
  readonly setup: MultiplayerPrivateSetup;
}): JSX.Element {
  const side = () => props.setup.side() ?? 'white';
  const paired = () => multiplayerSides(props.game).length === 2;
  const allReady = () =>
    multiplayerSides(props.game).every((which) => props.setup.ready(which));
  return (
    <Narrative
      purpose="instruction"
      update="event"
      dataSet={{ testid: 'multiplayer-setup-status' }}
    >
      <Show
        when={props.setup.side() !== null}
        fallback={<Trans>Watching players set up.</Trans>}
      >
        <Show
          when={props.setup.ready(side())}
          fallback={<SetupCompleteness setup={props.setup} />}
        >
          <Show
            when={allReady()}
            fallback={
              <Show
                when={paired()}
                fallback={<Trans>Ready. Waiting for other players.</Trans>}
              >
                <Trans>Ready. Waiting for your opponent.</Trans>
              </Show>
            }
          >
            <Show
              when={paired()}
              fallback={<Trans>All players are ready.</Trans>}
            >
              <Trans>Both players are ready.</Trans>
            </Show>
          </Show>
        </Show>
      </Show>
    </Narrative>
  );
}
