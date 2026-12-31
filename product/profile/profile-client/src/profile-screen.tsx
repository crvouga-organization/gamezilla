import { useLingui } from '@platform/lingui-solid-client/macro';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';
import { AvatarRefusedChangeNotice } from './profile-refusal';
import { useProfileScreenSlots } from './profile-screen-slots';
import { ProfileScreenView } from './profile-screen-view';
import {
  type ProfileTabKey,
  SocialProfileTabs,
} from './social-profile-tabs-view';
import { useOwnProfile } from './use-own-profile';
import { useOwnProfileAppearance } from './use-profile-appearance';
import { useUserActivityFeed, useUserProfileView } from './use-social-profile';
import { useUsernameChange } from './use-username-change';

function useProfileShare(userId: () => string) {
  const env = useOptionalClientEnv();
  const report = useOutcome();
  const { t } = useLingui();
  if (!env) return undefined;
  return () => {
    const id = userId();
    if (id.length === 0) return;
    const path = `/profile/user/${id}`;
    if (env.shareLink) {
      void env
        .shareLink(path)
        .catch(() =>
          report({ result: 'failed', message: t`Couldn't share the profile` })
        );
      return;
    }
    const url = `${env.origin()}${path}`;
    void env.clipboard.writeText(url).then(
      () => report({ result: 'completed', message: t`Link copied` }),
      () => report({ result: 'failed', message: t`Couldn't copy the link` })
    );
  };
}

function useOwnProfileView(userId: () => string, enabled: boolean) {
  const viewQuery = enabled ? useUserProfileView(userId) : null;
  const viewRegion = createMemo(() =>
    viewQuery !== null ? queryRegion(viewQuery(), (val) => val) : null
  );
  return () => {
    const region = viewRegion();
    return region?.kind === 'ready' ? region.values : null;
  };
}

/** `/profile`: wires `ProfileScreenView` to profile data and Instagram-style tabs. */
export function ProfileScreen(): JSX.Element {
  const slots = useProfileScreenSlots();
  const router = useRouter();
  const engine = useSyncEngine();
  const { profileId, status, identity, standInName } = useOwnProfile();
  const appearance = useOwnProfileAppearance();
  const usernameChange = useUsernameChange();
  const [activeTab, setActiveTab] = createSignal<ProfileTabKey>('activity');
  const myId = () => identity()?.profileId ?? '';
  const share = useProfileShare(myId);
  const socialEnabled = slots.socialEnabled === true;
  const userId = () => profileId() ?? '';
  const profileView = useOwnProfileView(userId, socialEnabled);
  const activityFeed = socialEnabled ? useUserActivityFeed(userId) : undefined;
  return (
    <ProfileScreenView
      status={status()}
      identity={identity()}
      preferences={appearance.visible()}
      standInName={standInName()}
      usernameChange={usernameChange()}
      notice={<AvatarRefusedChangeNotice />}
      friendsStats={slots.stats?.()}
      friendsActions={slots.actions?.()}
      friendsCount={slots.count?.()}
      onOpenFriends={slots.openFriends}
      friendsPlaying={slots.playing?.()}
      matchActivity={slots.matchActivity?.()}
      leaderboard={slots.leaderboard?.()}
      profileView={profileView()}
      tabs={{ active: activeTab(), choose: setActiveTab }}
      onShareProfile={share}
      tabsContent={
        socialEnabled && myId().length > 0 ? (
          <SocialProfileTabs
            userId={myId()}
            activityFeed={activityFeed}
            isOwnProfile
            activeTab={activeTab()}
            onTabChange={setActiveTab}
            profileView={profileView()}
            onRetry={() => engine.refreshQueries()}
            onFindFriends={() => router.push('/search')}
            friendsPlaying={slots.playing?.()}
            recommendedFriends={slots.recommendedFriends?.()}
            matchActivity={slots.matchActivity?.(myId())}
            leaderboard={slots.leaderboard?.(myId())}
          />
        ) : undefined
      }
      onChangeAvatar={() => router.push('/profile/avatar?from=profile')}
      onEditProfile={() => router.push('/profile/edit')}
      onChooseUsername={() => router.push('/profile/handle')}
      onOpenSettings={router.push}
      onRetry={() => engine.refreshQueries()}
    />
  );
}
