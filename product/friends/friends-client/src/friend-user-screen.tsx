import { useLingui } from '@platform/lingui-solid-client/macro';
import { queryRegion } from '@platform/sync-engine-snapshots-client/query-region';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import type { ReportReason } from '@product/friends-shared/block-user-mutation';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import type { FriendProfile } from '@product/friends-shared/friends-types';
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
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import {
  FriendLiveSpaceJoin,
  FriendLiveSpaceStatus,
} from '@product/spaces-client/friend-live-space';
import { usePlayerSafety } from '@product/spaces-client/player-safety';
import { useFriendLiveSpace } from '@product/spaces-client/use-friend-live-space';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import type { FriendUserPresence } from './friend-user-screen-content';
import {
  type FriendUserConfirming,
  FriendUserScreenView,
} from './friend-user-screen-view';
import { FriendsRefusedChangeNotice } from './friends-refused-change-notice';
import { PlayWithFriend, PlayWithFriendView } from './play-with-friend';
import { useBlockUser } from './use-block-user';
import { useFriendActionMutations } from './use-friend-action-mutations';
import { useFriendRequestFeedback } from './use-friend-request-feedback';
import {
  readRouteParam,
  useFriendUserProfile,
} from './use-friend-user-profile';
import { useRemoveFriend } from './use-friendship-change';
import { useFriendshipRelation } from './use-friendship-status';
import { usePersonLabel } from './use-person-label';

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
  if (!env) return undefined;
  return () => {
    const path = `/profile/user/${userId()}`;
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

function useReadyProfileView(userId: () => string) {
  const viewQuery = useUserProfileView(userId);
  const viewRegion = createMemo(() => queryRegion(viewQuery(), (val) => val));
  const view = () => {
    const r = viewRegion();
    return r.kind === 'ready' ? r.values : null;
  };
  const landed = () => {
    const kind = viewRegion().kind;
    return kind !== 'reading' && kind !== 'not_downloaded';
  };
  return { view, landed };
}

function useFriendUserHolds(userId: () => string) {
  const profileRead = useReadyProfileView(userId);
  const liveSpace = useFriendLiveSpace(userId);
  return {
    profileView: profileRead.view,
    identityHeld: () => !profileRead.landed() || liveSpace.isLoading(),
    sectionsHeld: () => !profileRead.landed(),
  };
}

function FriendUserPlay(props: {
  readonly profile: FriendProfile;
  readonly mayInvite: boolean | undefined;
}): JSX.Element {
  const label = usePersonLabel();
  const name = () => label(props.profile);
  const held = () => (
    <Show when={props.mayInvite !== false}>
      <PlayWithFriendView name={name()} play={null} />
    </Show>
  );
  return (
    <FriendLiveSpaceJoin
      hostAccountId={props.profile.userId}
      prominent
      pending={held()}
      fallback={
        <Show when={props.mayInvite} fallback={held()}>
          <PlayWithFriend userId={props.profile.userId} name={name()} />
        </Show>
      }
    />
  );
}

function FriendUserTabs(props: {
  readonly isFriend: boolean;
  readonly userId: string;
  readonly activeTab: ProfileTabKey;
  readonly onTabChange: (tab: ProfileTabKey) => void;
  readonly profileView: UserProfileViewResult | null;
}): JSX.Element {
  const slots = useProfileScreenSlots();
  return (
    <SocialProfileTabs
      userId={props.userId}
      isOwnProfile={false}
      isFriend={props.isFriend}
      activeTab={props.activeTab}
      onTabChange={props.onTabChange}
      profileView={props.profileView}
      matchActivity={slots.matchActivity?.(props.userId)}
      leaderboard={slots.leaderboard?.(props.userId)}
    />
  );
}

function useFriendUserRequests(
  userId: () => string,
  relation: ReturnType<typeof useFriendshipRelation>
) {
  const actions = useFriendActionMutations({
    userId,
    incomingRequestId: relation.incomingRequestId,
    outgoingRequestId: relation.outgoingRequestId,
  });
  const requestOutcome = useFriendRequestFeedback({
    userId,
    outgoingRequestId: relation.outgoingRequestId,
  });
  return { actions, requestOutcome };
}

function FriendUserScreenBody(props: { userId: string }): JSX.Element {
  const userId = () => props.userId;
  const slots = useProfileScreenSlots();
  const relation = useFriendshipRelation(userId);
  const userProfile = useFriendUserProfile(userId);
  const presence = useFriendUserPresence(userProfile);
  const danger = useFriendUserDanger(userId);
  const safety = usePlayerSafety();
  const [activeTab, setActiveTab] = createSignal<ProfileTabKey>('activity');
  const shareProfile = useShareUserLink(userId);
  const holds = useFriendUserHolds(userId);
  const profileView = holds.profileView;
  const { actions, requestOutcome } = useFriendUserRequests(userId, relation);
  return (
    <FriendUserScreenView
      presence={relation.status() === null ? 'loading' : presence()}
      profile={userProfile.profile()}
      status={relation.status() ?? 'none'}
      requestOutcome={requestOutcome()}
      actions={actions}
      confirming={danger.confirming()}
      notice={<FriendsRefusedChangeNotice />}
      profileView={profileView()}
      liveStatus={<FriendLiveSpaceStatus hostAccountId={userId()} />}
      identityHeld={holds.identityHeld()}
      sectionsHeld={holds.sectionsHeld()}
      liveAction={
        <FriendUserPlay
          profile={userProfile.profile()}
          mayInvite={profileView()?.canInviteToSpace}
        />
      }
      tabs={{ active: activeTab(), choose: setActiveTab }}
      onShareProfile={shareProfile}
      headToHead={(name) => slots.headToHead?.(userId(), name)}
      tabsContent={
        <FriendUserTabs
          isFriend={relation.status() === 'friends'}
          userId={userId()}
          activeTab={activeTab()}
          onTabChange={setActiveTab}
          profileView={profileView()}
        />
      }
      onRetry={userProfile.refreshProfile}
      onChanged={() => void userProfile.refreshProfile()}
      onRequestRemove={() => danger.setConfirming('remove')}
      onRequestBlock={() => danger.setConfirming('block')}
      onRequestReport={() => danger.setConfirming('report')}
      onCancelConfirm={() => danger.setConfirming(null)}
      onRemove={danger.handlers.onRemove}
      onBlock={danger.handlers.onBlock}
      onSafety={safety()}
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
          confirming={null}
          denial={denial}
          onRetry={() => Promise.resolve()}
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
