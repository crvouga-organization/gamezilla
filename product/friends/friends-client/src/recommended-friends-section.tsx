import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import {
  queryRegion,
  regionSettled,
} from '@platform/sync-engine-snapshots-client/query-region';
import {
  Action,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type FriendRecommendationReason,
  type RecommendedFriend,
  recommendedFriends,
} from '@product/friends-shared/recommended-friends-query';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { useFriendRequestErrorText } from './friend-request-error-label';
import { FriendRequestListStatus } from './friend-request-list-status';
import { useOutgoingFriendRequests } from './use-friend-requests';
import {
  SendFriendRequestError,
  useSendFriendRequest,
} from './use-send-friend-request';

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
  readonly requestId?: string | undefined;
  readonly sending?: boolean;
  readonly onOpen: () => void;
  readonly onAdd: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const label = useReasonLabel();
  const moderation = useModeration();
  const name = () =>
    usernameLabel(moderation(), props.person.username, props.person.userId);
  const description = (): JSX.Element => {
    if (props.sent)
      return <FriendRequestListStatus requestId={props.requestId} />;
    return props.person.reasons.map(label).find((reason) => reason !== '');
  };
  return (
    <Entry
      behavior="visit"
      identity={
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(props.person.avatarConfig)}
          seedFallback={props.person.userId}
          name={name()}
          purpose="directory"
        />
      }
      title={name() || props.person.userId}
      description={description()}
      href={`/profile/user/${props.person.userId}`}
      navigate={() => props.onOpen()}
      secondaryAction={
        props.sent ? undefined : (
          <Action
            scope="item"
            purpose="alternative"
            name={
              props.sending
                ? undefined
                : name()
                  ? t`Add friend (${name()})`
                  : t`Add friend`
            }
            label={t`Add`}
            pending={props.sending === true}
            pendingLabel={t`Sending…`}
            task="invite"
            run={props.onAdd}
            dataSet={{
              testid: `recommended-friend-add-${props.person.userId}`,
            }}
          />
        )
      }
    />
  );
}

/**
 * "People you may know" on the person's own Friends tab, presentational:
 * one row per suggestion with its strongest reason and Add friend or
 * the current request status. Nothing while there is nobody to suggest.
 */
export function RecommendedFriendsView(props: {
  readonly people: readonly RecommendedFriend[];
  readonly sentIds: ReadonlySet<string>;
  readonly requestIdFor?: (userId: string) => string | undefined;
  readonly sendingIds?: ReadonlySet<string>;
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
          <For each={props.people} keyed={(person) => person.userId}>
            {(person) => (
              <RecommendedFriendCard
                person={person()}
                sent={props.sentIds.has(person().userId)}
                requestId={props.requestIdFor?.(person().userId)}
                sending={props.sendingIds?.has(person().userId) === true}
                onOpen={() => props.onOpen(person().userId)}
                onAdd={() => props.onAdd(person().userId)}
              />
            )}
          </For>
        </Collection>
      </Section>
    </Show>
  );
}

export function useRecommendedPeople() {
  const query = createQuery(recommendedFriends, () => ({ limit: 8 }));
  const region = createMemo(() => queryRegion(query(), (val) => val));
  return {
    settled: () => regionSettled(region()),
    people: (): readonly RecommendedFriend[] => {
      const current = region();
      return current.kind === 'ready' ? current.values.recommendations : [];
    },
  };
}

/** {@link RecommendedFriendsView} from the synced suggestions. */
export function RecommendedFriendsSection(): JSX.Element {
  const suggested = useRecommendedPeople();
  return <RecommendedPeople people={suggested.people()} />;
}

/** {@link RecommendedFriendsView}, sending requests on Add. */
export function RecommendedPeople(props: {
  readonly people: readonly RecommendedFriend[];
}): JSX.Element {
  const router = useRouter();
  const send = useSendFriendRequest();
  const outcome = useOutcome();
  const failureText = useFriendRequestErrorText();
  const outgoing = useOutgoingFriendRequests();
  const [sending, setSending] = createSignal<ReadonlySet<string>>(new Set());
  const requestIds = createMemo(
    () => new Map(outgoing.requests().map((r) => [r.toUserId, r.id]))
  );
  const sentIds = createMemo(() => new Set(requestIds().keys()));

  const onAdd = async (userId: string) => {
    if (sentIds().has(userId) || sending().has(userId)) return;
    setSending((prev) => new Set([...prev, userId]));
    try {
      await send(userId);
    } catch (error) {
      outcome({
        result: 'failed',
        message: failureText(
          error instanceof SendFriendRequestError ? error.code : ''
        ),
      });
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
      people={props.people}
      sentIds={sentIds()}
      requestIdFor={(userId) => requestIds().get(userId)}
      sendingIds={sending()}
      onOpen={(userId) => router.push(`/profile/user/${userId}`)}
      onAdd={(userId) => void onAdd(userId)}
    />
  );
}
