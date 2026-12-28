import { Button } from '@platform/ui-client/button';
import { EmbeddedScreen } from '@platform/ui-client/embedded-screen';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import type { JSX } from '@solidjs/web';
import { ScreenExampleFrame } from '../../storybook/fixtures/screen-example-frame';

export default function EmbeddedTaskExample(): JSX.Element {
  return (
    <ScreenExampleFrame>
      <EmbeddedScreen
        screenId="example-embedded-task"
        title="Round options"
        subtitle="The command is under the thumb on phones and follows the content on wide layouts."
        footer={
          <Button title="Start round" variant="solid" size="lg" fullWidth />
        }
      >
        <MenuSection title="This round">
          <MenuRow title="Pace" value="Relaxed" />
          <MenuRow title="Spectators" value="Allowed" />
        </MenuSection>
      </EmbeddedScreen>
    </ScreenExampleFrame>
  );
}
