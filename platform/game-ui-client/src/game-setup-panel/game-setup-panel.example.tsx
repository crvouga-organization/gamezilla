import { GameTurnPill } from '@platform/game-ui-client/game-turn-pill';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ScreenExampleSetup } from '../../storybook/fixtures/screen-example-game';

export default function GameSetupPanelExample(): JSX.Element {
  const [ready, setReady] = createSignal(false);
  return (
    <ExampleRoot>
      <ScreenExampleSetup onStart={() => setReady(true)} />
      <Show when={ready()}>
        <GameTurnPill live title="Ready to play" tone="success" />
      </Show>
    </ExampleRoot>
  );
}
