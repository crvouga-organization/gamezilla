import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { awaitingSetups } from '@libs/game-matchmaking-shared-ts/game-state';
import { multiplayerSides } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { GameInformation } from '@pkgs/game-ui-client-ts/game-activity';
import { SetupDecision } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { dynamicComponent, For, Show } from 'solid-js';
import type { MultiplayerPrivateSetup } from './use-multiplayer-private-setup';

function SetupChooser(props: {
  readonly game: MultiplayerGame;
  readonly setup: MultiplayerPrivateSetup;
  readonly side: GameSide;
  readonly offline: boolean;
  readonly onChoose: (setup: string) => Promise<void>;
}): JSX.Element {
  const presentation = useGamePresentation();
  const SetupBoard = dynamicComponent(
    () => presentation(props.game.fen).SetupBoard
  );
  return (
    <>
      <Show when={presentation(props.game.fen).SetupBoard}>
        <SetupBoard
          setup={props.setup.draft()}
          side={props.side}
          locked={props.offline}
          onChange={(next: string) => props.setup.arrange(next)}
          testId="multiplayer-setup"
        />
      </Show>
      <SetupDecision
        task="commit"
        offline={props.offline}
        complete={props.setup.complete()}
        randomize={() => props.setup.random()}
        choose={() => props.onChoose(props.setup.draft())}
      />
    </>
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

function SetupStatusLine(props: {
  readonly game: MultiplayerGame;
  readonly setup: MultiplayerPrivateSetup;
}): JSX.Element {
  const side = () => props.setup.side() ?? 'white';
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
    </Narrative>
  );
}

/**
 * While a matched game waits for private setups: the person's own setup
 * board until they choose it (once, for good), whether it is complete, and
 * who is ready, which the other person and every watcher see too.
 */
export function MultiplayerPrivateSetupPanel(props: {
  readonly game: MultiplayerGame;
  readonly setup: MultiplayerPrivateSetup;
  readonly onChoose: (setup: string) => Promise<void>;
}): JSX.Element {
  const sync = useSyncEngine();
  const offline = () => !sync.status().online;
  return (
    <Show when={props.setup.has() && awaitingSetups(props.game)}>
      <GameInformation topic="private-setup">
        <Show when={props.setup.choosing()}>
          <SetupChooser
            game={props.game}
            setup={props.setup}
            side={props.setup.side() ?? 'white'}
            offline={offline()}
            onChoose={props.onChoose}
          />
        </Show>
        <SetupStatusLine game={props.game} setup={props.setup} />
        <MultiplayerSetupReadiness game={props.game} setup={props.setup} />
      </GameInformation>
    </Show>
  );
}

function MultiplayerSetupReadiness(props: {
  readonly game: MultiplayerGame;
  readonly setup: MultiplayerPrivateSetup;
}): JSX.Element {
  const presentation = useGamePresentation();
  return (
    <Section
      purpose="participants"
      dataSet={{ testid: 'multiplayer-setup-readiness' }}
    >
      <For each={multiplayerSides(props.game)}>
        {(which) => (
          <Section
            purpose="participant"
            dataSet={{ testid: `multiplayer-setup-readiness-${which}` }}
          >
            <Narrative purpose="metadata">
              {presentation(props.game.fen).sideLabel(which)}
            </Narrative>
            <Show
              when={props.setup.ready(which)}
              fallback={
                <Status
                  meaning="neutral"
                  label={<Trans>Getting ready</Trans>}
                />
              }
            >
              <Status meaning="success" label={<Trans>Ready</Trans>} />
            </Show>
          </Section>
        )}
      </For>
    </Section>
  );
}
