import {
  GameLobbyDock,
  GameLobbyScreen,
  GameModeCard,
} from '@platform/game-ui-client/game-lobby';
import { GamePlayerBar } from '@platform/game-ui-client/game-player-bar';
import { GameSearchStage } from '@platform/game-ui-client/game-search-stage';
import { Avatar } from '@platform/ui-client/avatar';
import { Badge } from '@platform/ui-client/badge';
import { Button } from '@platform/ui-client/button';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { WifiOffIcon } from '@platform/ui-client/icons';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type GameSearchStageExampleProps = {
  timed: boolean;
  offline: boolean;
  onStop: () => void;
};

export default function GameSearchStageExample(
  props: GameSearchStageExampleProps
): JSX.Element {
  return (
    <ExampleRoot bounded>
      <GameLobbyScreen
        screenId="example-search"
        dock={
          <GameLobbyDock>
            <Button
              title="Stop"
              size="lg"
              fullWidth
              disabled={props.offline}
              onClick={() => props.onStop()}
              dataSet={{ testid: 'example-stop' }}
            />
          </GameLobbyDock>
        }
      >
        <GameModeCard eyebrow="Rated match · Untimed" title="Connect Four" />
        <GameSearchStage
          motif="discs"
          title={props.offline ? 'Offline' : 'Searching…'}
          description={
            props.offline
              ? 'You can still be matched offline. Reconnect to check or stop your search.'
              : 'Looking for a 5+3 Connect Four opponent.'
          }
          elapsed={props.offline ? 'Searched 42 seconds' : '42 seconds'}
          mark={
            props.offline ? <WifiOffIcon size="lg" tone="warning" /> : undefined
          }
          seat={
            <GamePlayerBar
              avatar={<Avatar kind="person" />}
              name="River"
              trailing={
                <Show when={props.timed}>
                  <Badge intent="neutral" label="5 min + 3 sec" />
                </Show>
              }
              dataSet={{ testid: 'example-search-seat' }}
            />
          }
        />
      </GameLobbyScreen>
    </ExampleRoot>
  );
}
