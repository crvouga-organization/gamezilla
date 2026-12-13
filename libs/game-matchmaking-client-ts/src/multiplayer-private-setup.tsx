import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { multiplayerSides } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { GameActionButton } from '@pkgs/game-ui-client-ts/game-action-button';
import { GameActions } from '@pkgs/game-ui-client-ts/game-section';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { P } from '@pkgs/ui-root-client-ts/text';
import { dynamic, type JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { MultiplayerPrivateSetup } from './use-multiplayer-private-setup';

type SetupProps = {
  readonly game: MultiplayerGame;
  readonly setup: MultiplayerPrivateSetup;
};

export function MultiplayerSetupBoard(props: SetupProps): JSX.Element {
  const presentation = useGamePresentation();
  const sync = useSyncEngine();
  const SetupBoard = dynamic(() => presentation(props.game.fen).SetupBoard);
  return (
    <Show
      when={props.setup.choosing() && presentation(props.game.fen).SetupBoard}
    >
      <SetupBoard
        setup={props.setup.draft()}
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
      <GameActions>
        <Button
          title={<Trans>Random setup</Trans>}
          variant="outline"
          intent="neutral"
          dataSet={{ testid: 'multiplayer-setup-random' }}
          disabled={!sync.status().online}
          onClick={() => props.setup.random()}
        />
        <GameActionButton
          title={<Trans>Choose this setup</Trans>}
          variant="solid"
          dataSet={{ testid: 'multiplayer-setup-choose' }}
          disabled={!props.setup.complete() || !sync.status().online}
          operation={() => props.onChoose(props.setup.draft())}
        />
      </GameActions>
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

export function SetupStatusLine(props: SetupProps): JSX.Element {
  const side = () => props.setup.side() ?? 'white';
  const allReady = () =>
    multiplayerSides(props.game).every((which) => props.setup.ready(which));
  return (
    <P
      variant="caption"
      role="status"
      dataSet={{ testid: 'multiplayer-setup-status' }}
    >
      <Show
        when={props.setup.side() !== null}
        fallback={<Trans>The players are choosing their private setups.</Trans>}
      >
        <Show
          when={props.setup.ready(side())}
          fallback={<SetupCompleteness setup={props.setup} />}
        >
          <Show
            when={allReady()}
            fallback={
              <Trans>You are ready. Waiting for the other player.</Trans>
            }
          >
            <Show
              when={multiplayerSides(props.game).length === 2}
              fallback={<Trans>All players are ready.</Trans>}
            >
              <Trans>Both players are ready.</Trans>
            </Show>
          </Show>
        </Show>
      </Show>
    </P>
  );
}
