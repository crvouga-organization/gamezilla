import { ExampleRoot } from '@platform/ui-client/fixtures/example-root';
import { ExampleSection } from '@platform/ui-client/fixtures/example-section';
import { Pane } from '@platform/ui-client/pane';
import { StackHorizontal, StackVertical } from '@platform/ui-client/stack';
import { P } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';
import { EmbeddedFrame } from './embedded-frame';

export default function EmbeddedFrameExample(): JSX.Element {
  return (
    <ExampleRoot>
      <ExampleSection title="An in-tree app, filling its pane">
        <StackHorizontal gap="sm" minHeight="row">
          <Pane border>
            <EmbeddedFrame title="Alice's phone">
              <StackVertical grow align="center" justify="center">
                <P variant="caption">{'Embedded app'}</P>
              </StackVertical>
            </EmbeddedFrame>
          </Pane>
          <Pane border>
            <EmbeddedFrame title="Blank document" src="about:blank" />
          </Pane>
        </StackHorizontal>
      </ExampleSection>
    </ExampleRoot>
  );
}
