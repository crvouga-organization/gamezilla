import {
  type FriendRecommendationReason,
  type RecommendedFriend,
  recommendedFriends,
} from '@libs/friends-shared-ts/recommended-friends-query';
import { sendFriendRequestMutation } from '@libs/friends-shared-ts/send-friend-request-mutation';
import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameLabel } from '@libs/moderation-shared-ts/display';
import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { queryRegion } from '@pkgs/sync-engine-client-ts/query-region';
import {
  Action,
  useOutcome,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Heading, Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';

import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { FriendRequestSentTag } from './friend-action-status-renderers';
import { useOutgoingFriendRequests } from './use-friend-requests';

function useReasonLabel(): (reason: FriendRecommendationReason) => string {
  const { t } = useLingui();
  return (r) => {
    const map: Record<FriendRecommendationReason['code'], () => string> = {
      mutual_friends: () =>
        (r.count ?? 1) === 1
          ? t`1 mutual friend`
          : t`${String(r.count ?? 1)} mutual friends`,
      played_together: () => t`Played together`,
      shared_space: () => t`Shared a space`,
      nearby: () => '',
      same_city: () => '',
      same_region: () => '',
      same_country: () => '',
      same_play_style: () => t`Similar play style`,
    };
    return map[r.code]();
  };
}

/**
 * One suggested person: their own avatar, name, the strongest reason they
 * were suggested (one, so it reads whole beside Add friend on a phone), and
 * Add friend.
 */
export function RecommendedFriendCard(props: {
  readonly person: RecommendedFriend;
  readonly sent: boolean;
  readonly onOpen: () => void;
  readonly onAdd: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const label = useReasonLabel();
  const moderation = useModeration();
  const name = () =>
    usernameLabel(moderation(), props.person.username, props.person.userId);
  const why = (): string =>
    props.person.reasons.map(label).find((reason) => reason !== '') ?? '';
  return (
    <Entry
      behavior="perform"
      identity={
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(props.person.avatarConfig)}
          seedFallback={props.person.userId}
          name={name()}
          purpose="directory"
        />
      }
      title={name() || props.person.userId}
      description={
        props.sent ? (
          <FriendRequestSentTag />
        ) : why() === '' ? undefined : (
          <Phrase purpose="participant">{why()}</Phrase>
        )
      }
      run={props.onOpen}
      secondaryAction={
        <Show when={!props.sent}>
          <Action
            scope="item"
            purpose="alternative"
            label={t`Add friend`}
            task="invite"
            run={props.onAdd}
            dataSet={{
              testid: `recommended-friend-add-${props.person.userId}`,
            }}
          />
        </Show>
      }
    />
  );
}

/**
 * "People you may know" on the person's own Friends tab, presentational:
 * one row per suggestion with its strongest reason and Add friend (Request
 * sent once sent). Nothing while there is nobody to suggest.
 */
export function RecommendedFriendsView(props: {
  readonly people: readonly RecommendedFriend[];
  readonly sentIds: ReadonlySet<string>;
  readonly onOpen: (userId: string) => void;
  readonly onAdd: (userId: string) => void;
}): JSX.Element {
  return (
    <Show when={props.people.length > 0}>
      <Section purpose="collection" testId="recommended-friends-section">
        <Heading purpose="section">
          <Trans>People you may know</Trans>
        </Heading>
        <Collection scope="sequence">
          <For each={props.people}>
            {(person) => (
              <RecommendedFriendCard
                person={person}
                sent={props.sentIds.has(person.userId)}
                onOpen={() => props.onOpen(person.userId)}
                onAdd={() => props.onAdd(person.userId)}
              />
            )}
          </For>
        </Collection>
      </Section>
    </Show>
  );
}

/** {@link RecommendedFriendsView} from the synced suggestions, sending requests on Add. */
export function RecommendedFriendsSection(): JSX.Element {
  const router = useRouter();
  const query = createQuery(recommendedFriends, () => ({ limit: 8 }));
  const region = createMemo(() => queryRegion(query(), (val) => val));
  const mutations = useMutationClient();
  const outcome = useOutcome();
  const { t } = useLingui();
  const createId = useCreateId();
  const outgoing = useOutgoingFriendRequests();
  const [sending, setSending] = createSignal<ReadonlySet<string>>(new Set());
  const sentIds = createMemo(
    () => new Set([...sending(), ...outgoing.requests().map((r) => r.toUserId)])
  );

  const items = (): readonly RecommendedFriend[] => {
    const r = region();
    return r.kind === 'ready' ? r.values.recommendations : [];
  };

  const showRequestFailure = () => {
    outcome({
      result: 'failed',
      message: t`Couldn't send that friend request. Try again later.`,
    });
  };

  const onAdd = async (userId: string) => {
    if (sentIds().has(userId)) return;
    setSending((prev) => new Set([...prev, userId]));
    try {
      const result = await mutations.mutate(sendFriendRequestMutation, {
        requestId: createId(),
        toUserId: userId,
      });
      if (!result.ok) showRequestFailure();
    } catch {
      showRequestFailure();
    } finally {
      setSending((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
    }
  };

  return (
    <RecommendedFriendsView
      people={items()}
      sentIds={sentIds()}
      onOpen={(userId) => router.push(`/profile/user/${userId}`)}
      onAdd={(userId) => void onAdd(userId)}
    />
  );
}
