import { InTurn } from '@platform/clock-client/in-turn';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import { Profile } from '@platform/ui-semantic-client/semantic-profile';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { Restriction } from '@platform/ui-semantic-client/semantic-state';
import type { ReportReason } from '@product/friends-shared/block-user-mutation';
import type { FriendActionMutations } from '@product/friends-shared/friend-action-types';
import type {
  FriendProfile,
  FriendshipStatus,
} from '@product/friends-shared/friends-types';
import { useModeration } from '@product/moderation-client/moderation-context';
import { storedText } from '@product/moderation-shared/user-written';
import { ProfileBioMetaView } from '@product/profile-client/profile-bio-meta-view';
import type { ProfileTabKey } from '@product/profile-client/social-profile-tabs-view';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';
import { FriendProfileHeader } from './friend-profile-header';
import {
  FriendRequestFeedbackView,
  type FriendRequestOutcome,
} from './friend-request-feedback-view';
import { FriendUserBlockedNote } from './friend-user-blocked-note';
import { FriendUserDangerModals } from './friend-user-danger-modals';
import type { FriendUserPresence } from './friend-user-screen-content';
import {
  FriendUserIdentityActions,
  FriendUserPlaceholder,
} from './friend-user-screen-content';
import { useFriendOptions } from './use-friend-options';
import { friendUserBreadcrumbName } from './use-friend-user-profile';

export type FriendUserConfirming = 'remove' | 'block' | 'report' | null;

export type FriendUserScreenViewProps = {
  readonly presence: FriendUserPresence;
  /** The person as this device knows them (username empty until synced). */
  readonly profile: FriendProfile;
  readonly status: FriendshipStatus;
  /** Delivery of the current request or the refusal that outlived its local row. */
  readonly requestOutcome: FriendRequestOutcome | null;
  /** The friend pills' mutations, bound to this person. */
  readonly actions: FriendActionMutations;
  /** Why the last Add was refused, so the pill can say so. */
  readonly addFailureCode: string | null;
  readonly confirming: FriendUserConfirming;
  /** Set when the person may not use friends; replaces the whole profile. */
  readonly denial?: DenialView | undefined;
  /** Inline notice for a refused friend change, under the identity. */
  readonly notice?: JSX.Element;
  readonly profileView?: UserProfileViewResult | null | undefined;
  /** What they are doing in a live space now, under their name. */
  readonly liveStatus?: JSX.Element | undefined;
  /** Join (or Open) their live space, or Play with them, among their actions. */
  readonly liveAction?: JSX.Element | undefined;
  /** What the viewer and this person have played together. */
  readonly headToHead?:
    | ((name: () => string) => JSX.Element | undefined)
    | undefined;
  readonly tabsContent?: JSX.Element | undefined;
  readonly onSelectTab?: ((tab: ProfileTabKey) => void) | undefined;
  readonly onShareProfile?: (() => void) | undefined;
  readonly onRetry: () => void;
  /** A pill's mutation succeeded: refresh what the profile shows. */
  readonly onChanged: () => void;
  readonly onRequestRemove: () => void;
  readonly onRequestBlock: () => void;
  readonly onRequestReport: () => void;
  readonly onCancelConfirm: () => void;
  /** Removes the friend; the dialog shows dismissible success or a retryable error. */
  readonly onRemove: () => Promise<void>;
  /** Blocks the person; the dialog shows dismissible success or a retryable error. */
  readonly onBlock: () => Promise<void>;
  /** Reports and blocks the person for the chosen reason. */
  readonly onReport: (reason: ReportReason) => Promise<void>;
};

function useMenuActions(props: {
  readonly relationship: FriendUserScreenViewProps;
}) {
  return useFriendOptions({
    status: () => props.relationship.status,
    onRemove: () => props.relationship.onRequestRemove(),
    onBlock: () => props.relationship.onRequestBlock(),
    onReport: () => props.relationship.onRequestReport(),
    username: () => storedText(props.relationship.profile.username),
    onShare: () => props.relationship.onShareProfile,
  });
}

function isBlocked(status: FriendshipStatus): boolean {
  return status === 'blocked_by_me' || status === 'blocked_by_them';
}

function useShownName(props: {
  readonly relationship: FriendUserScreenViewProps;
}): () => string {
  const moderation = useModeration();
  return () =>
    friendUserBreadcrumbName(
      moderation(),
      props.relationship.profile,
      props.relationship.profile.userId
    );
}

function FriendUserBlockedState(props: {
  readonly relationship: FriendUserScreenViewProps;
  readonly name: string;
}): JSX.Element {
  return (
    <Show when={props.relationship.status === 'blocked_by_me'}>
      <FriendUserBlockedNote name={props.name} />
    </Show>
  );
}

function isSettled(status: FriendshipStatus): boolean {
  return status === 'friends' || status === 'blocked_by_them';
}

function FriendUserActionsRow(props: {
  readonly relationship: Pick<
    FriendUserScreenViewProps,
    | 'status'
    | 'requestOutcome'
    | 'liveAction'
    | 'profile'
    | 'actions'
    | 'addFailureCode'
    | 'onChanged'
  >;
}): JSX.Element {
  return (
    <>
      <Show when={props.relationship.status === 'friends'}>
        {props.relationship.liveAction}
      </Show>
      <Show when={!isSettled(props.relationship.status)}>
        <Section purpose="workspace">
          <FriendUserIdentityActions
            profile={props.relationship.profile}
            status={props.relationship.status}
            delivery={props.relationship.requestOutcome?.status}
            mutations={props.relationship.actions}
            addFailureCode={props.relationship.addFailureCode}
            onChanged={() => props.relationship.onChanged()}
          />
        </Section>
      </Show>
    </>
  );
}

function FriendUserWords(props: {
  readonly relationship: Pick<
    FriendUserScreenViewProps,
    | 'profile'
    | 'profileView'
    | 'status'
    | 'actions'
    | 'addFailureCode'
    | 'onChanged'
    | 'liveStatus'
  >;
}): JSX.Element {
  return (
    <FriendProfileHeader
      profile={props.relationship.profile}
      joinedAt={
        isBlocked(props.relationship.status)
          ? null
          : props.relationship.profileView?.joinedAt
      }
      status={
        <>
          <Show when={isSettled(props.relationship.status)}>
            <FriendUserIdentityActions
              profile={props.relationship.profile}
              status={props.relationship.status}
              mutations={props.relationship.actions}
              addFailureCode={props.relationship.addFailureCode}
              onChanged={() => props.relationship.onChanged()}
            />
          </Show>
          <Show when={!isBlocked(props.relationship.status)}>
            {props.relationship.liveStatus}
          </Show>
        </>
      }
    />
  );
}

function useFriendUserBreadcrumbs(props: {
  readonly relationship: FriendUserScreenViewProps;
}) {
  const moderation = useModeration();
  const heading = () => {
    if (props.relationship.presence === 'deleted')
      return <Trans>Account deleted</Trans>;
    if (props.relationship.presence === 'unavailable')
      return <Trans>Profile unavailable</Trans>;
    return friendUserBreadcrumbName(
      moderation(),
      props.relationship.profile,
      props.relationship.profile.userId
    );
  };
  return createMemo(() => [
    { name: <Trans>Profile</Trans>, href: '/profile' },
    { name: heading() },
  ]);
}

function useProfileShare(props: {
  readonly relationship: FriendUserScreenViewProps;
}) {
  const { t } = useLingui();
  return createMemo(() =>
    isBlocked(props.relationship.status) ||
    props.relationship.onShareProfile === undefined
      ? undefined
      : {
          label: t`Share`,
          name: t`Share profile`,
          run: props.relationship.onShareProfile,
          testId: 'friend-profile-share',
        }
  );
}

function FriendUserSections(props: {
  readonly relationship: FriendUserScreenViewProps;
}): JSX.Element {
  const name = useShownName(props);
  return (
    <>
      <Show when={!isBlocked(props.relationship.status)}>
        <FriendRequestFeedbackView
          outcome={props.relationship.requestOutcome}
        />
        <ProfileBioMetaView
          reserveStats={props.relationship.tabsContent !== undefined}
          view={props.relationship.profileView ?? null}
          onSelectTab={(tab) => props.relationship.onSelectTab?.(tab)}
        />
        {props.relationship.headToHead?.(name)}
        {props.relationship.tabsContent}
      </Show>
      <FriendUserBlockedState relationship={props.relationship} name={name()} />
      {props.relationship.notice}
    </>
  );
}

function FriendUserShownView(props: {
  readonly relationship: FriendUserScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const options = useMenuActions(props);
  const share = useProfileShare(props);
  const breadcrumbs = useFriendUserBreadcrumbs(props);
  const name = useShownName(props);
  return (
    <Profile
      subject="member"
      route="friend-user"
      trail={breadcrumbs()}
      options={options()}
      optionsName={t`More`}
      requestPending={props.relationship.status === 'pending_incoming'}
      share={share()}
      portrait={
        <FriendProfileAvatar
          profile={props.relationship.profile}
          purpose="profile"
        />
      }
      identity={<FriendUserWords relationship={props.relationship} />}
      actions={<FriendUserActionsRow relationship={props.relationship} />}
    >
      <InTurn>
        <FriendUserSections relationship={props.relationship} />
      </InTurn>
      <FriendUserDangerModals
        username={storedText(props.relationship.profile.username)}
        name={name()}
        removeOpen={props.relationship.confirming === 'remove'}
        blockOpen={props.relationship.confirming === 'block'}
        reportOpen={props.relationship.confirming === 'report'}
        onCloseRemove={() => props.relationship.onCancelConfirm()}
        onCloseBlock={() => props.relationship.onCancelConfirm()}
        onCloseReport={() => props.relationship.onCancelConfirm()}
        onRemove={() => props.relationship.onRemove()}
        onBlock={() => props.relationship.onBlock()}
        onReport={(reason) => props.relationship.onReport(reason)}
      />
    </Profile>
  );
}

function FriendUserProfileView(props: {
  readonly relationship: FriendUserScreenViewProps;
}): JSX.Element {
  const breadcrumbs = useFriendUserBreadcrumbs(props);
  const missing = () =>
    props.relationship.presence === 'shown'
      ? null
      : props.relationship.presence;
  return (
    <Show
      when={missing()}
      fallback={<FriendUserShownView relationship={props.relationship} />}
    >
      {(presence) => (
        <Directory route="friend-user" trail={breadcrumbs()}>
          <FriendUserPlaceholder
            presence={presence()}
            onRetry={() => props.relationship.onRetry()}
          />
        </Directory>
      )}
    </Show>
  );
}

/**
 * `/profile/user/:userId`, presentational: another person's profile with
 * their friendship status pills, request outcome, Remove / Block confirms,
 * and its loading, unreachable, withdrawn and permission-denied states.
 * `FriendUserScreen` wires it to the sync engine and the friend mutations.
 */
export function FriendUserScreenView(
  props: FriendUserScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={<FriendUserProfileView relationship={props} />}
    >
      {(denial) => (
        <Directory
          route="friends-permission-gate"
          trail={[
            { name: <Trans>Profile</Trans>, href: '/profile' },
            { name: <Trans>Friends</Trans> },
          ]}
        >
          <Restriction denial={denial()} />
        </Directory>
      )}
    </Show>
  );
}
