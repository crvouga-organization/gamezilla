import { ContentScreen } from '@platform/ui-client/content-screen';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import { Notice } from '@platform/ui-client/notice';
import type { JSX } from '@solidjs/web';
import { ScreenExampleFrame } from '../../storybook/fixtures/screen-example-frame';

export default function ContentScreenExample(): JSX.Element {
  return (
    <ScreenExampleFrame>
      <ContentScreen
        screenId="example-content"
        breadcrumbs={[{ name: 'Device details' }]}
      >
        <Notice>This device is connected.</Notice>
        <MenuSection title="Device">
          <MenuRow title="Name" value="Personal phone" />
          <MenuRow title="Last active" value="Today" />
        </MenuSection>
        <p class="text textBody">
          Details, notices, and documents share this readable column. Longer
          content scrolls without moving the screen header.
        </p>
      </ContentScreen>
    </ScreenExampleFrame>
  );
}
