import { useOptionalClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { queryRegion } from '@pkgs/sync-engine-client-ts/query-region';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useOutcome } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';
import { AvatarRefusedChangeNotice } from './avatar-refused-change-notice';
import { useProfileScreenSlots } from './profile-screen-slots';
import { ProfileScreenView } from './profile-screen-view';
import {
  type ProfileTabKey,
  SocialProfileTabs,
} from './social-profile-tabs-view';
import { useOwnProfile } from './use-own-profile';
import { useUserActivityFeed, useUserProfileView } from './use-social-profile';
import { useUsernameChange } from './use-username-change';

function useProfileShare(userId: () => string) {
  const env = useOptionalClientEnv();
  const report = useOutcome();
  const { t } = useLingui();
  return () => {
    const id = userId();
    if (id.length === 0) return;
    const origin = env?.origin() ?? '';
    const url = `${origin}/profile/user/${id}`;
    void (env?.clipboard.writeText(url) ?? Promise.resolve()).then(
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
  return {
    reading: () => viewRegion()?.kind === 'reading',
    values: () => {
      const region = viewRegion();
      return region?.kind === 'ready' ? region.values : null;
    },
  };
}

/** `/profile`: wires `ProfileScreenView` to profile data and Instagram-style tabs. */
export function ProfileScreen(): JSX.Element {
  const slots = useProfileScreenSlots();
  const router = useRouter();
  const engine = useSyncEngine();
  const { profileId, status, identity, standInName } = useOwnProfile();
  const usernameChange = useUsernameChange();
  const [activeTab, setActiveTab] = createSignal<ProfileTabKey>('activity');
  const myId = () => identity()?.profileId ?? '';
  const share = useProfileShare(myId);
  const socialEnabled = slots.socialEnabled === true;
  // The default tab and the profile details only need the ID, not the profile row.
  const userId = () => profileId() ?? '';
  const view = useOwnProfileView(userId, socialEnabled);
  const activityFeed = socialEnabled ? useUserActivityFeed(userId) : undefined;
  const profileView = view.values;
  const shownStatus = () =>
    status() === 'ready' && view.reading() ? 'loading' : status();
  return (
    <ProfileScreenView
      status={shownStatus()}
      identity={identity()}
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
      onSelectTab={setActiveTab}
      onOpenPrivacy={() => router.push('/profile/social-privacy')}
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
            friendsPlaying={slots.playing?.()}
            recommendedFriends={slots.recommendedFriends?.()}
            matchActivity={slots.matchActivity?.(myId())}
            leaderboard={slots.leaderboard?.(myId())}
          />
        ) : undefined
      }
      onChangeAvatar={() => router.push('/profile/avatar')}
      onEditProfile={() => router.push('/profile/edit')}
      onOpenSettings={() => router.push('/more')}
      onChooseUsername={() => router.push('/profile/handle')}
      onRetry={() => void engine.refreshQueries()}
    />
  );
}
