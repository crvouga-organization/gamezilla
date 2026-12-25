import { GameColumn } from '@pkgs/game-ui-client-ts/game-screen';
import { EmbeddedScreen } from '@pkgs/ui-root-client-ts/embedded-screen';
import { ExampleRoot } from '@pkgs/ui-root-client-ts/fixtures/example-root';
import { Surface } from '@pkgs/ui-root-client-ts/surface';
import { ScreenExampleStage } from './screen-example-game';

export function Workspace(props: {
  inset: 'standard' | 'narrow' | 'narrowest';
}) {
  return (
    <ExampleRoot grow>
      <EmbeddedScreen
        screenId="precision-inset"
        width="full"
        title="Select positions"
        compactInset={props.inset}
      >
        <GameColumn>
          <Surface
            tone="muted"
            padding="none"
            dataSet={{ testid: 'precision-workspace' }}
          >
            <ScreenExampleStage square />
          </Surface>
        </GameColumn>
      </EmbeddedScreen>
    </ExampleRoot>
  );
}
