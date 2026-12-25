import { Button } from '@platform/ui-client/button';
import { CloseIconButton } from '@platform/ui-client/close-icon-button';
import {
  FloatingPanel,
  FloatingPanelHeader,
} from '@platform/ui-client/floating-panel';
import { StackVertical } from '@platform/ui-client/stack';
import { P } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import { ExampleSection } from '../../storybook/fixtures/example-section';

export default function FloatingPanelExample(): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [recording, setRecording] = createSignal(false);
  return (
    <ExampleRoot>
      <ExampleSection title="A window over the page (bottom-end corner)">
        <StackVertical gap="sm" align="start">
          <Button title="Open window" onClick={() => setOpen(true)} />
          <Button
            title="Show recording control"
            variant="outline"
            onClick={() => setRecording(true)}
          />
        </StackVertical>
        <Show when={open()}>
          <FloatingPanel
            label="Feedback"
            size="window"
            header={
              <FloatingPanelHeader
                title="Feedback"
                handleLabel="Feedback window"
                trailing={<CloseIconButton onClick={() => setOpen(false)} />}
              />
            }
          >
            <StackVertical padding="lg">
              <P>{'The page behind stays usable.'}</P>
            </StackVertical>
          </FloatingPanel>
        </Show>
        <Show when={recording()}>
          <FloatingPanel label="Recording" role="region">
            <P variant="caption" role="status">
              {'Recording…'}
            </P>
            <Button
              title="Stop"
              size="sm"
              onClick={() => setRecording(false)}
            />
          </FloatingPanel>
        </Show>
      </ExampleSection>
    </ExampleRoot>
  );
}
