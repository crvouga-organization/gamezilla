import { PrimaryJourney } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { ProfileEditScreen } from './profile-edit-screen';

export default function ProfileEditRoute(): JSX.Element {
  return (
    <PrimaryJourney purpose="retained-fallback" path="/profile/edit">
      <ProfileEditScreen />
    </PrimaryJourney>
  );
}
