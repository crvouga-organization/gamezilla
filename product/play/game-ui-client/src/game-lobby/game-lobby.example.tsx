import { Button } from '@platform/ui-client/button';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import { games } from '@product/game-ui-client/fixtures/game-ids';

import {
  GameLobbyDock,
  GameLobbyScreen,
  GameModeCard,
} from '@product/game-ui-client/game-lobby';
import { GameSubject } from '@product/game-ui-client/game-subject';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';

export type GameLobbyExampleProps = {
  players: number;
  ready: boolean;
  summary: boolean;

  onReady: () => void;
};

const NAMES = ['River', 'Atlas', 'Juniper', 'Sol', 'Wren', 'Indigo', 'Marlow'];

export default function GameLobbyExample(
  props: GameLobbyExampleProps
): JSX.Element {
  return (
    <ExampleRoot bounded>
      <GameLobbyScreen
        screenId="example-lobby"
        dock={
          <GameLobbyDock
            status={
              props.ready ? 'Waiting for the host.' : 'Ready when you are.'
            }
          >
            <Button
              title={props.ready ? "I'm not ready" : "I'm ready"}
              variant={props.ready ? 'outline' : 'solid'}
              size="lg"
              fullWidth
              onClick={() => props.onReady()}
            />
          </GameLobbyDock>
        }
      >
        <GameSubject gameId={games.connectFour}>
          <GameModeCard
            eyebrow="Game session"
            title="Connect Four"
            summary={
              <Show when={props.summary}>
                Line up four discs in a row before your opponent does.
              </Show>
            }
            facts={[
              { id: 'players', label: 'Players', value: props.players },
              { id: 'clock', label: 'Clock', value: '5 min' },
              { id: 'rating', label: 'Rating', value: 'Unrated' },
            ]}
          />
        </GameSubject>
        <MenuSection title="Players">
          <For each={NAMES.slice(0, props.players)}>
            {(name) => <MenuRow title={name} />}
          </For>
        </MenuSection>
      </GameLobbyScreen>
    </ExampleRoot>
  );
}
