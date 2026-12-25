import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { onSettled } from 'solid-js';
import { prefetchAvatarStyles } from './avatar-style';
import { ProfileEditScreenView } from './profile-edit-screen-view';
import { useOwnProfile } from './use-own-profile';

/** `/profile/edit`: routes each `ProfileEditScreenView` row to its editor. */
export function ProfileEditScreen(): JSX.Element {
  const router = useRouter();
  const profile = useOwnProfile();
  const engine = useSyncEngine();
  onSettled(() => {
    void prefetchAvatarStyles();
  });
  return (
    <ProfileEditScreenView
      status={profile.status()}
      identity={profile.identity()}
      onRetry={() => void engine.refreshQueries()}
      onOpenDetails={() => router.push('/profile/details')}
      onOpenSocialPrivacy={() => router.push('/profile/social-privacy')}
      onOpenPrivacy={() => router.push('/profile/privacy')}
      onOpenUsername={() => router.push('/profile/handle')}
      onOpenAvatar={() => router.push('/profile/avatar')}
    />
  );
}
