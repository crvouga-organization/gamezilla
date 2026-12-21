import { useOptionalClientEnv } from '@libs/app-env-client-ts/client-env-context';
import type { ReportReason } from '@libs/friends-shared-ts/block-user-mutation';
import type { FriendActionMutations } from '@libs/friends-shared-ts/friend-action-types';
import { markWritten } from '@libs/moderation-shared-ts/user-written';
import { DecisionGate } from '@libs/permissions-client-ts/decision-gate';
import { useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useProfileScreenSlots } from '@libs/profile-client-ts/profile-screen-slots';
import {
  type ProfileTabKey,
  SocialProfileTabs,
} from '@libs/profile-client-ts/social-profile-tabs-view';
import { useUserProfileView } from '@libs/profile-client-ts/use-social-profile';
import {
  FriendLiveSpaceJoin,
  FriendLiveSpaceStatus,
} from '@libs/spaces-client-ts/friend-live-space';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { queryRegion } from '@pkgs/sync-engine-client-ts/query-region';
import { useOutcome } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useLocalSearchParams } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import type { FriendUserPresence } from './friend-user-screen-content';
import {
  type FriendUserConfirming,
  FriendUserScreenView,
} from './friend-user-screen-view';
import { FriendsRefusedChangeNotice } from './friends-refused-change-notice';
import { useBlockUser } from './use-block-user';
import { useFriendActionMutations } from './use-friend-action-mutations';
import { useFriendRequestFeedback } from './use-friend-request-feedback';
import { useFriendRequestIdsForUser } from './use-friend-request-ids';
import {
  readRouteParam,
  useFriendUserProfile,
} from './use-friend-user-profile';
import { useFriendshipStatus } from './use-friendship-status';
import { useRemoveFriend } from './use-remove-friend';

function useFriendUserPresence(
  userProfile: ReturnType<typeof useFriendUserProfile>
): () => FriendUserPresence {
  return () => {
    if (userProfile.unreachable()) return 'unreachable';
    if (userProfile.loading()) return 'loading';
    if (userProfile.deleted()) return 'deleted';
    if (!userProfile.unavailable()) return 'shown';
    return 'unavailable';
  };
}

function useFriendUserDanger(userId: () => string) {
  const [confirming, setConfirming] = createSignal<FriendUserConfirming>(null);
  const removeFriend = useRemoveFriend();
  const blockUser = useBlockUser();
  const handlers = {
    onRemove: () => removeFriend(userId()),
    onBlock: () => blockUser(userId()),
    onReport: (reason: ReportReason) => blockUser(userId(), reason),
  };
  return { confirming, setConfirming, handlers };
}

function useShareUserLink(userId: () => string) {
  const env = useOptionalClientEnv();
  const report = useOutcome();
  const { t } = useLingui();
  return () => {
    const path = `/profile/user/${userId()}`;
    if (env?.shareLink) {
      void env
        .shareLink(path)
        .catch(() =>
          report({ result: 'failed', message: t`Couldn't copy the link` })
        );
      return;
    }
    const origin = env?.origin() ?? '';
    const url = `${origin}${path}`;
    void (env?.clipboard.writeText(url) ?? Promise.resolve()).then(
      () => report({ result: 'completed', message: t`Link copied` }),
      () => report({ result: 'failed', message: t`Couldn't copy the link` })
    );
  };
}

function useReadyProfileView(userId: () => string) {
  const viewQuery = useUserProfileView(userId);
  const viewRegion = createMemo(() => queryRegion(viewQuery(), (val) => val));
  return () => {
    const r = viewRegion();
    return r.kind === 'ready' ? r.values : null;
  };
}

function FriendUserScreenBody(props: { userId: string }): JSX.Element {
  const userId = () => props.userId;
  const slots = useProfileScreenSlots();
  const status = useFriendshipStatus(userId);
  const requestIds = useFriendRequestIdsForUser(userId);
  const userProfile = useFriendUserProfile(userId);
  const presence = useFriendUserPresence(userProfile);
  const danger = useFriendUserDanger(userId);
  const [activeTab, setActiveTab] = createSignal<ProfileTabKey>('activity');
  const shareProfile = useShareUserLink(userId);
  const profileView = useReadyProfileView(userId);
  const actions = useFriendActionMutations({
    userId,
    incomingRequestId: requestIds.incomingRequestId,
    outgoingRequestId: requestIds.outgoingRequestId,
  });
  const requestOutcome = useFriendRequestFeedback({
    userId,
    outgoingRequestId: requestIds.outgoingRequestId,
  });
  return (
    <FriendUserScreenView
      presence={status() === null ? 'loading' : presence()}
      profile={userProfile.profile()}
      status={status() ?? 'none'}
      requestOutcome={requestOutcome()}
      actions={actions.mutations}
      addFailureCode={actions.addFailureCode()}
      confirming={danger.confirming()}
      notice={<FriendsRefusedChangeNotice />}
      profileView={profileView()}
      liveStatus={<FriendLiveSpaceStatus hostAccountId={userId()} />}
      liveAction={<FriendLiveSpaceJoin hostAccountId={userId()} prominent />}
      onSelectTab={setActiveTab}
      onShareProfile={shareProfile}
      tabsContent={
        <SocialProfileTabs
          userId={userId()}
          isOwnProfile={false}
          activeTab={activeTab()}
          onTabChange={setActiveTab}
          profileView={profileView()}
          matchActivity={slots.matchActivity?.(userId())}
          leaderboard={slots.leaderboard?.(userId())}
        />
      }
      onRetry={userProfile.refreshProfile}
      onChanged={userProfile.refreshProfile}
      onRequestRemove={() => danger.setConfirming('remove')}
      onRequestBlock={() => danger.setConfirming('block')}
      onRequestReport={() => danger.setConfirming('report')}
      onCancelConfirm={() => danger.setConfirming(null)}
      onRemove={danger.handlers.onRemove}
      onBlock={danger.handlers.onBlock}
      onReport={danger.handlers.onReport}
    />
  );
}

const NO_MUTATIONS: FriendActionMutations = {
  addFriend: () => Promise.resolve(),
  confirmRequest: () => Promise.resolve(),
  deleteRequest: () => Promise.resolve(),
  cancelRequest: () => Promise.resolve(),
  unblock: () => Promise.resolve(),
};

/** `/profile/user/:userId`: wires `FriendUserScreenView` to permissions, sync and mutations. */
export function FriendUserScreen(): JSX.Element {
  const params = useLocalSearchParams<{ userId: string }>();
  const userId = () => readRouteParam(params().userId);
  const decision = useDecision(PERMISSION.friendsUse);
  return (
    <DecisionGate
      decision={decision()}
      subject="friends"
      denied={(denial) => (
        <FriendUserScreenView
          presence="loading"
          profile={{
            userId: userId(),
            username: markWritten('username', ''),
            avatarConfig: null,
          }}
          status="none"
          requestOutcome={null}
          actions={NO_MUTATIONS}
          addFailureCode={null}
          confirming={null}
          denial={denial}
          onRetry={() => undefined}
          onChanged={() => undefined}
          onRequestRemove={() => undefined}
          onRequestBlock={() => undefined}
          onRequestReport={() => undefined}
          onCancelConfirm={() => undefined}
          onRemove={() => Promise.resolve()}
          onBlock={() => Promise.resolve()}
          onReport={() => Promise.resolve()}
        />
      )}
    >
      <Show when={userId()} keyed>
        {(id) => <FriendUserScreenBody userId={id} />}
      </Show>
    </DecisionGate>
  );
}
