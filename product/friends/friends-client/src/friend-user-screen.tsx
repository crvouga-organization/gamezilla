import { useLingui } from '@platform/lingui-solid-client/macro';
import { queryRegion } from '@platform/sync-engine-client/query-region';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { ReportReason } from '@product/friends-shared/block-user-mutation';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import { markWritten } from '@product/moderation-shared/user-written';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useProfileScreenSlots } from '@product/profile-client/profile-screen-slots';
import {
  type ProfileTabKey,
  SocialProfileTabs,
} from '@product/profile-client/social-profile-tabs-view';
import { useUserProfileView } from '@product/profile-client/use-social-profile';
import {
  FriendLiveSpaceJoin,
  FriendLiveSpaceStatus,
} from '@product/spaces-client/friend-live-space';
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
import {
  readRouteParam,
  useFriendUserProfile,
} from './use-friend-user-profile';
import { useFriendshipRelation } from './use-friendship-status';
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
  const relation = useFriendshipRelation(userId);
  const userProfile = useFriendUserProfile(userId);
  const presence = useFriendUserPresence(userProfile);
  const danger = useFriendUserDanger(userId);
  const [activeTab, setActiveTab] = createSignal<ProfileTabKey>('activity');
  const shareProfile = useShareUserLink(userId);
  const profileView = useReadyProfileView(userId);
  const actions = useFriendActionMutations({
    userId,
    incomingRequestId: relation.incomingRequestId,
    outgoingRequestId: relation.outgoingRequestId,
  });
  const requestOutcome = useFriendRequestFeedback({
    userId,
    outgoingRequestId: relation.outgoingRequestId,
  });
  return (
    <FriendUserScreenView
      presence={relation.status() === null ? 'loading' : presence()}
      profile={userProfile.profile()}
      status={relation.status() ?? 'none'}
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
