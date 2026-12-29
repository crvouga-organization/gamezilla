import { t } from '@lingui/core/macro';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { DenialReason } from '@platform/policy-shared/policy';
import { ACCOUNT_PROOF_MAX_AGE_MS } from '@product/permissions-shared/privacy-permission';
import { MEMBERSHIP_NAME } from '@product/product-identity-shared/product-identity';
import type { Accessor } from 'solid-js';

const PROOF_MINUTES = ACCOUNT_PROOF_MAX_AGE_MS / 60_000;

const COPY: Readonly<Record<string, () => string>> = {
  'unlock.appearance.title': () => t`This customization is unavailable`,
  'unlock.appearance.body': () => t`You can still use the default appearance.`,
  'unlock.host-only.title': () => t`Only the host can do this`,
  'unlock.host-only.body': () => t`Ask the host, or host a space of your own.`,
  'unlock.members-only.title': () => t`Join the space first`,
  'unlock.members-only.body': () =>
    t`You can do this once you are in the space.`,
  'unlock.game-creator-only.title': () =>
    t`Only the person who set up this game can change it`,
  'unlock.game-creator-only.body': () =>
    t`Ask them, or set up a game of your own.`,
  'unlock.author-only.title': () => t`Only the author can change this`,
  'unlock.author-only.body': () => t`You can still play it.`,
  'unlock.attempt-owner.title': () => t`This attempt belongs to someone else`,
  'unlock.attempt-owner.body': () => t`Start the puzzle yourself to play it.`,
  'unlock.team-only.title': () => t`This page is for our team`,
  'unlock.team-only.body': () =>
    t`Everything else in the app is still open to you.`,
  'unlock.profile-private.title': () => t`This isn't shared with you`,
  'unlock.profile-private.body': () =>
    t`Each person chooses who can see their profile.`,
  'unlock.space-private.title': () => t`This space is private`,
  'unlock.space-private.body': () => t`Ask the host to invite you.`,
  'unlock.space-invite.title': () => t`You can't invite this person`,
  'unlock.space-invite.body': () =>
    t`They may limit who can invite them to spaces.`,
  'unlock.friend-request.title': () => t`You can't send this friend request`,
  'unlock.friend-request.body': () =>
    t`They may limit who can send them requests.`,
  'unlock.billing-off.title': () => t`Plans aren't available right now`,
  'unlock.billing-off.body': () => t`Try again later.`,
  'unlock.subscribe-unavailable.title': () => t`You can't subscribe right now`,
  'unlock.subscribe-unavailable.body': () =>
    t`You can manage an existing membership in Billing.`,
  'unlock.puzzle-management.body': () =>
    t`You can still play puzzles and make your own.`,
  'unlock.multiplayer.finish.body': () =>
    t`You can play one multiplayer game at a time. Finish or resign it, then try again.`,
  'unlock.game-session.finish.body': () =>
    t`Finish or cancel it, then try again.`,
  'unlock.puzzle-management.title': () =>
    t`Only the puzzle team can load puzzles`,
  'unlock.multiplayer.finish.title': () =>
    t`Finish your current multiplayer game first`,
  'unlock.game-session.finish.title': () => t`Finish your Game Session first`,
  'unlock.privacy.proof.title': () => t`Prove the account again to continue`,
  'unlock.privacy.proof.body': () =>
    t`To keep your data safe, export and deletion need a sign-in from the last ${PROOF_MINUTES} minutes. Sign in again, then try once more. Nothing has changed yet.`,
  'unlock.privacy.connection.title': () => t`This choice needs a connection`,
  'unlock.privacy.connection.body': () =>
    t`Export and deletion only happen while you are online, so nothing is saved to send later. Reconnect, then try again.`,
  'unlock.rated.limit.title': () => t`You've hit today's puzzle limit`,
  'unlock.rated.limit.body': () => t`Come back at midnight UTC.`,
  'unlock.hint.limit.title': () => t`You've used today's hints`,
  'unlock.hint.limit.body': () => t`Come back at midnight UTC.`,
  'unlock.puzzle-play.limit.title': () =>
    t`You've reached today's puzzle limit`,
  'unlock.puzzle-play.limit.body': () => t`Come back at midnight UTC.`,
  'unlock.online-game.limit.title': () =>
    t`You've reached today's online game limit`,
  'unlock.online-game.limit.body': () => t`Come back at midnight UTC.`,
  'unlock.matched.keep-playing.title': () =>
    t`You've used today's matched games`,
  'unlock.matched.keep-playing.body': () => t`Come back at midnight UTC.`,
  'unlock.usage.limit.body': () =>
    t`Check your daily limits in Usage or come back at midnight UTC.`,
  'unlock.account.title': () => t`Sign in to continue`,
  'unlock.friends.title': () => t`Sign in to add friends`,
  'unlock.friends.body': () =>
    t`Friends let you find each other and jump into shared spaces.`,
  'unlock.people-search.title': () => t`Sign in to search for people`,
  'unlock.people-search.body': () =>
    t`Find friends by username and send requests.`,
  'unlock.notifications.title': () => t`Sign in to see notifications`,
  'unlock.notifications.body': () =>
    t`Friend requests and space invites will land here.`,
  'unlock.billing-subscribe.title': () => t`Sign in to subscribe`,
  'unlock.hosted-spaces.title': () => t`You've reached the hosting limit`,
  'unlock.hosted-spaces.body': () =>
    t`Check your hosted spaces in Usage. Stop an active space to free up a place.`,
};

const CTA: Readonly<Record<string, () => string>> = {
  billing: () => t`View membership`,
  signup: () => t`Sign in`,
  usage: () => t`View usage`,
};

const REASON_TITLE: Readonly<Record<DenialReason, () => string>> = {
  quota_exhausted: () => t`You've used this for now`,
  limit_reached: () => t`You've reached your limit`,
  not_granted: () => t`Not available`,
  requires_account: () => t`Sign in to continue`,
  requires_connection: () => t`This choice needs a connection`,
  requires_recent_proof: () => t`Prove the account again to continue`,
  restricted: () => t`Not available on this account`,
};

export function unlockCopy(key: string | undefined): string | undefined {
  return key === undefined ? undefined : COPY[key]?.();
}

export function unlockCtaLabel(target: string | undefined): string | undefined {
  return target === undefined ? undefined : CTA[target]?.();
}

export function denialReasonTitle(reason: DenialReason | undefined): string {
  return REASON_TITLE[reason ?? 'not_granted']();
}

export function resetsInLabel(resetsAtMs: number, nowMs: number): string {
  const minutes = Math.max(1, Math.ceil((resetsAtMs - nowMs) / 60_000));
  if (minutes < 60) return t`Resets in ${minutes} min`;
  const hours = Math.ceil(minutes / 60);
  return t`Resets in ${hours} h`;
}

export function useMembershipName(): Accessor<string> {
  const { t } = useLingui();
  return () =>
    t({
      id: 'membership.name',
      message: `${MEMBERSHIP_NAME}`,
    });
}
