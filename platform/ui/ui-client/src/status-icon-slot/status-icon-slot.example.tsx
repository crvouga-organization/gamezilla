import { Button } from '@platform/ui-client/button';
import { WifiOffIcon } from '@platform/ui-client/icons';
import { StackHorizontal } from '@platform/ui-client/stack';
import { StatusIconSlot } from '@platform/ui-client/status-icon-slot';
import { Surface } from '@platform/ui-client/surface';
import { P } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import { ExampleSection } from '../../storybook/fixtures/example-section';

export default function StatusIconSlotExample(): JSX.Element {
  const [offline, setOffline] = createSignal(true);
  return (
    <ExampleRoot>
      <ExampleSection title="The slot keeps its room while the status is gone">
        <Surface tone="surface" radius="control" padding="sm">
          <StackHorizontal align="center" gap="sm">
            <P variant="label">{'Header'}</P>
            <StatusIconSlot
              shown={offline()}
              icon={WifiOffIcon}
              label="The host is offline."
            />
            <P variant="caption">{'Next item never moves'}</P>
          </StackHorizontal>
        </Surface>
        <Button
          title={offline() ? 'Back online' : 'Go offline'}
          size="sm"
          intent="neutral"
          onClick={() => setOffline((value) => !value)}
        />
      </ExampleSection>
    </ExampleRoot>
  );
}
