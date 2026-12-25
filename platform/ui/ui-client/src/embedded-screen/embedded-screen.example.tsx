import { EmbeddedScreen } from '@platform/ui-client/embedded-screen';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import type { JSX } from '@solidjs/web';
import { ScreenExampleFrame } from '../../storybook/fixtures/screen-example-frame';

export default function EmbeddedScreenExample(): JSX.Element {
  return (
    <ScreenExampleFrame>
      <EmbeddedScreen
        screenId="example-embedded"
        title="Round options"
        subtitle="The host owns the back button and top bar."
      >
        <MenuSection title="This round">
          <MenuRow title="Pace" value="Relaxed" />
          <MenuRow title="Spectators" value="Allowed" />
        </MenuSection>
      </EmbeddedScreen>
    </ScreenExampleFrame>
  );
}
