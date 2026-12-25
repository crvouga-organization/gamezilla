import { ActivityRegion } from '@platform/ui-client/activity-region';
import { Button } from '@platform/ui-client/button';
import { Surface } from '@platform/ui-client/surface';
import { P } from '@platform/ui-client/text';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { ExampleRoot } from '../../storybook/fixtures/example-root';
import { ExampleSection } from '../../storybook/fixtures/example-section';

export default function ActivityRegionExample(): JSX.Element {
  const [presses, setPresses] = createSignal(0);
  return (
    <ExampleRoot>
      <ExampleSection title="Any press inside counts as activity">
        <ActivityRegion onActivity={() => setPresses((n) => n + 1)}>
          <Surface tone="muted" radius="card" padding="lg" gap="sm">
            <P variant="caption">{`Activity seen ${String(presses())} times`}</P>
            <Button title="A control inside" size="sm" intent="neutral" />
          </Surface>
        </ActivityRegion>
      </ExampleSection>
    </ExampleRoot>
  );
}
