import { expectSoon } from '@platform/async-shared/deferred';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { onSettled } from 'solid-js';
import { prefetchAvatarStyles } from './avatar-style';
import { ProfileEditScreenView } from './profile-edit-screen-view';
import { useOwnProfile } from './use-own-profile';
import {
  useOwnProfileAppearance,
  useSaveProfileAppearance,
} from './use-profile-appearance';

/** `/profile/edit`: routes each `ProfileEditScreenView` row to its editor. */
export function ProfileEditScreen(): JSX.Element {
  const router = useRouter();
  const profile = useOwnProfile();
  const engine = useSyncEngine();
  const appearance = useOwnProfileAppearance();
  const save = useSaveProfileAppearance();
  onSettled(() => {
    expectSoon(prefetchAvatarStyles);
  });
  return (
    <ProfileEditScreenView
      status={profile.status()}
      identity={profile.identity()}
      preferences={
        appearance.isLoading()
          ? undefined
          : {
              saved: appearance.saved(),
              canShowBadge: appearance.canShowBadge(),
              canApplyTheme: appearance.canApplyTheme(),
              save,
            }
      }
      onRetry={() => engine.refreshQueries()}
      onNavigate={router.push}
    />
  );
}
