import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { ExampleSection } from '@platform/ui-client/fixtures/example-section';
import { Activate, Command } from '@platform/ui-semantic-client/semantic-action';
import { Notation } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { MoveStrip } from '@product/game-ui-client/move-strip';
import type { JSX } from '@solidjs/web';
import { createSignal, For } from 'solid-js';

const MOVES = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6'];

export default function MoveStripExample(): JSX.Element {
  const [selected, select] = createSignal(0);
  const last = MOVES.length - 1;
  const jump = (start: boolean) => (
    <Command
      intent="history"
      movement={start ? 'start' : 'end'}
      label={start ? 'Jump to start' : 'Jump to end'}
      reviewing={selected() !== last}
      disabled={selected() === (start ? 0 : last)}
      run={() => select(start ? 0 : last)}
    />
  );
  return (
    <ExampleRoot>
      <ExampleSection title="Moves between jump controls">
        <MoveStrip leading={jump(true)} trailing={jump(false)}>
          <For each={MOVES}>
            {(move, index) => {
              const current = () => selected() === index();
              return (
                <Activate
                  intent="review-move"
                  name={move}
                  selected={current()}
                  run={() => select(index())}
                >
                  <Section purpose="move" current={current()}>
                    <Notation current={current()}>{move}</Notation>
                  </Section>
                </Activate>
              );
            }}
          </For>
        </MoveStrip>
      </ExampleSection>
      <ExampleSection title="No moves yet: the row keeps its height">
        <MoveStrip />
      </ExampleSection>
    </ExampleRoot>
  );
}
