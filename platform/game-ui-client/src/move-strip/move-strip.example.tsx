import { MoveStrip } from '@platform/game-ui-client/move-strip';
import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { ExampleSection } from '@platform/ui-client/fixtures/example-section';
import { Pressable } from '@platform/ui-client/pressable';
import { Code, P } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';

const MOVES = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6'];

export default function MoveStripExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="Moves between jump controls">
        <MoveStrip
          leading={<P variant="caption">{'«'}</P>}
          trailing={<P variant="caption">{'»'}</P>}
        >
          <For each={MOVES}>
            {(move) => (
              <Pressable shape="chip" paddingX="sm">
                <Code variant="label">{move}</Code>
              </Pressable>
            )}
          </For>
        </MoveStrip>
      </ExampleSection>
      <ExampleSection title="No moves yet: the row keeps its height">
        <MoveStrip />
      </ExampleSection>
    </ExampleRoot>
  );
}
