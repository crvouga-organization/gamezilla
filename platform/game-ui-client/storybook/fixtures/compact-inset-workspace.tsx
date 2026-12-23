import { GameColumn } from '@platform/game-ui-client/game-screen';
import { EmbeddedScreen } from '@platform/ui-client/embedded-screen';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { Surface } from '@platform/ui-client/surface';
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
