import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { SetupDecision } from '@product/game-ui-client/game-subject';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { dynamicComponent, Show } from 'solid-js';
import type { FramePlaySetup } from './game-frame-view-types';
import type { GameSessionScreenModel } from './use-game-session-screen';

/**
 * The game's own setup board for the person's private setup, rendered in the
 * play stage's preparation slot during the opening phase of play. What they
 * arrange never leaves their device until they confirm it, and then only the
 * room and they hold it; it locks once confirmed or while offline.
 */
export function GameSessionSetupBoard(props: {
  model: GameSessionScreenModel;
}): JSX.Element {
  const presentation = useGamePresentation();
  const setup = () => props.model.privateSetup;
  const side = () => props.model.mySide();
  const locked = (): boolean => !setup().choosing() || !props.model.connected();
  const SetupBoard = dynamicComponent(() => {
    const game = props.model.current();
    return presentation(game?.fen ?? props.model.initialPosition()).SetupBoard;
  });
  return (
    <SetupBoard
      setup={setup().draft()}
      position={props.model.current()?.fen ?? props.model.initialPosition()}
      side={side() ?? 'white'}
      locked={locked()}
      onChange={(next: string) => setup().arrange(next)}
      testId="game-session-setup"
    />
  );
}

export function GameSessionSetupActions(props: {
  readonly playSetup: FramePlaySetup;
  readonly offline: boolean;
  readonly onRandomSetup: () => Promise<void>;
  readonly onChooseSetup: () => Promise<void>;
}): JSX.Element {
  return (
    <Show when={props.playSetup.choosing}>
      <SetupDecision
        task="commit"
        scope="session"
        offline={props.offline}
        complete={props.playSetup.complete}
        randomize={() => {
          void props.onRandomSetup();
        }}
        choose={props.onChooseSetup}
      />
    </Show>
  );
}

function SetupCompleteness(props: {
  readonly playSetup: FramePlaySetup;
}): JSX.Element {
  return (
    <Show
      when={props.playSetup.complete}
      fallback={<Trans>Your private setup is incomplete.</Trans>}
    >
      <Trans>Your private setup is complete.</Trans>
    </Show>
  );
}

export function GameSessionSetupStatus(props: {
  readonly playSetup: FramePlaySetup;
  readonly viewerSide: GameSide | null;
}): JSX.Element {
  return (
    <Narrative
      purpose="instruction"
      update="event"
      dataSet={{ testid: 'game-session-setup-status' }}
    >
      <Show
        when={props.viewerSide !== null}
        fallback={<Trans>Watching players set up.</Trans>}
      >
        <Show
          when={props.playSetup.ready}
          fallback={<SetupCompleteness playSetup={props.playSetup} />}
        >
          <Show
            when={props.playSetup.allReady}
            fallback={
              <Show
                when={props.playSetup.manyPlayers}
                fallback={<Trans>Ready. Waiting for your opponent.</Trans>}
              >
                <Trans>Ready. Waiting for other players.</Trans>
              </Show>
            }
          >
            <Show
              when={props.playSetup.manyPlayers}
              fallback={<Trans>Both players are ready.</Trans>}
            >
              <Trans>All players are ready.</Trans>
            </Show>
          </Show>
        </Show>
      </Show>
    </Narrative>
  );
}
