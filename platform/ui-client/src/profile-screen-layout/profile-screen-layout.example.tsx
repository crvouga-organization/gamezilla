import { Avatar } from '@platform/ui-client/avatar';
import { Button } from '@platform/ui-client/button';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import { ProfileScreenLayout } from '@platform/ui-client/profile-screen-layout';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { ScreenExampleFrame } from '../../storybook/fixtures/screen-example-frame';

export default function ProfileScreenLayoutExample(): JSX.Element {
  const [editing, setEditing] = createSignal(false);
  return (
    <ScreenExampleFrame>
      <ProfileScreenLayout
        screenId="example-profile"
        breadcrumbs={[{ name: 'Profile' }]}
        identity={
          <>
            <Avatar size="xl" />
            <p class="text textHeading">Alex</p>
            <p class="text textCaption">@alex</p>
          </>
        }
        identityActions={
          <Button
            title={editing() ? 'Done' : 'Edit profile'}
            variant="outline"
            fullWidth
            onClick={() => setEditing(!editing())}
          />
        }
      >
        <MenuSection title="Activity">
          <MenuRow title="Rounds played" value="24" />
          <MenuRow title="Puzzles solved" value="18" />
        </MenuSection>
      </ProfileScreenLayout>
    </ScreenExampleFrame>
  );
}
