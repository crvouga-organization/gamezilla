import { EmbeddedScreen } from '@pkgs/ui-root-client-ts/embedded-screen';
import { ExampleRoot } from '@pkgs/ui-root-client-ts/fixtures/example-root';
import { Surface } from '@pkgs/ui-root-client-ts/surface';
import { P } from '@pkgs/ui-root-client-ts/text';

import { GameColumn } from './game-column';

/** Shows how an embedded board keeps a readable edge at each host inset. */
export function Workspace(props: {
  inset: 'standard' | 'narrow' | 'narrowest';
}) {
  return (
    <ExampleRoot grow>
      <EmbeddedScreen
        screenId="precision-inset"
        width="full"
        title="Precision board"
        compactInset={props.inset}
      >
        <GameColumn>
          <Surface
            tone="muted"
            padding="sm"
            dataSet={{ testid: 'precision-workspace' }}
          >
            <P>Board workspace</P>
            <P>The frame keeps one scroll owner and a readable board edge.</P>
          </Surface>
        </GameColumn>
      </EmbeddedScreen>
    </ExampleRoot>
  );
}
