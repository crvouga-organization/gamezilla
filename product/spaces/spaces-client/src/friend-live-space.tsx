import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Indicator } from '@platform/ui-semantic-client/semantic-status';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { openSpaceDetail } from './space-routes';
import { useFriendLiveSpace } from './use-friend-live-space';
import { useLiveSpaceTitles } from './use-live-space-titles';
import { useIsSpaceOpenLocally } from './use-open-space-session-ids';

export type FriendLiveSpaceSummary = {
  readonly hosting: boolean;
  /** The space's own name, when it has one (not the "<host>'s space" default). */
  readonly title?: string | null | undefined;
};

function FriendLiveSpaceWhat(props: {
  readonly space: FriendLiveSpaceSummary;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.space.title}
      fallback={
        <Show when={props.space.hosting} fallback={<Trans>In a space</Trans>}>
          <Trans>Hosting a space</Trans>
        </Show>
      }
    >
      {(title) => (
        <Show when={props.space.hosting} fallback={t`In ${title()}`}>
          {t`Hosting ${title()}`}
        </Show>
      )}
    </Show>
  );
}

/**
 * What a friend is doing in a live space, under their name: the room by its
 * name when it has one ("Hosting Friday game night"), with the online dot
 * (words and color together).
 */
export function FriendLiveSpaceStatusView(
  props: FriendLiveSpaceSummary
): JSX.Element {
  return (
    <Section purpose="attribute">
      <Indicator subject="person" state="online" />
      <Narrative purpose="summary">
        <FriendLiveSpaceWhat space={props} />
      </Narrative>
    </Section>
  );
}

export type FriendLiveSpaceAction = 'join' | 'open';

/**
 * The way into a friend's live space at the row's end: "Join", or "Open"
 * when this device already has it open, the lobby's words for the same
 * two actions. A small outlined pill, like every
 * row's one control.
 */
export function FriendLiveSpaceJoinView(props: {
  readonly action: FriendLiveSpaceAction;
  readonly onPress: () => void;
  /** The moderated label that distinguishes this action in a list. */
  readonly target?: { readonly room: string } | { readonly friend: string };
  /**
   * The friend's account id, for the control's handle: set on the friends
   * list, the one place a driver looks for it.
   */
  readonly hostAccountId?: string | undefined;
  /** The friend's own page: the solid button its actions lead with. */
  readonly prominent?: boolean | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const name = () => {
    const target = props.target;
    if (target === undefined) return undefined;
    if ('friend' in target)
      return props.action === 'open'
        ? t`Open space with ${target.friend}`
        : t`Join ${target.friend}`;
    return props.action === 'open'
      ? t`Open ${target.room}`
      : t`Join ${target.room}`;
  };
  return (
    <Action
      scope="turn"
      name={name()}
      purpose={props.prominent === true ? 'primary' : 'alternative'}
      label={
        <Show when={props.action === 'open'} fallback={<Trans>Join</Trans>}>
          <Trans>Open</Trans>
        </Show>
      }
      run={() => props.onPress()}
      dataSet={
        props.hostAccountId === undefined
          ? undefined
          : { testid: Handles.friendLiveSpace(props.hostAccountId) }
      }
    />
  );
}

/** A friend's live-space status, while they are in a live space. */
export function FriendLiveSpaceStatus(props: {
  readonly hostAccountId: string;
}): JSX.Element {
  const friend = useFriendLiveSpace(() => props.hostAccountId);
  return (
    <Show when={friend.live()?.spaceId} keyed>
      {(spaceId) => (
        <FriendLiveSpaceStatusFor
          spaceId={spaceId}
          hosting={friend.live()?.hosting ?? false}
        />
      )}
    </Show>
  );
}

function FriendLiveSpaceStatusFor(props: {
  readonly spaceId: string;
  readonly hosting: boolean;
}): JSX.Element {
  const live = useLiveSpaceTitles();
  return (
    <FriendLiveSpaceStatusView
      hosting={props.hosting}
      title={live.titles().get(props.spaceId) ?? null}
    />
  );
}

function FriendLiveSpaceJoinFor(props: {
  readonly spaceId: string;
  readonly hostAccountId: string;
  readonly prominent: boolean | undefined;
}): JSX.Element {
  const router = useRouter();
  const isOpen = useIsSpaceOpenLocally(() => props.spaceId);
  return (
    <FriendLiveSpaceJoinView
      action={isOpen() ? 'open' : 'join'}
      onPress={() => openSpaceDetail(router, props.spaceId)}
      hostAccountId={props.hostAccountId}
      prominent={props.prominent}
    />
  );
}

/**
 * Join (or Open) a friend's live space, while they are in one; otherwise
 * the `fallback`, such as the row's chevron.
 */
export function FriendLiveSpaceJoin(props: {
  readonly hostAccountId: string;
  readonly fallback?: JSX.Element;
  /** Drawn until it is known whether they are in one. */
  readonly pending?: JSX.Element;
  /** See {@link FriendLiveSpaceJoinView}. */
  readonly prominent?: boolean | undefined;
}): JSX.Element {
  const friend = useFriendLiveSpace(() => props.hostAccountId);
  return (
    <Show
      when={friend.live()?.spaceId}
      keyed
      fallback={
        <Show
          when={!friend.isLoading()}
          fallback={props.pending ?? <Loading scope="operation" />}
        >
          {props.fallback}
        </Show>
      }
    >
      {(spaceId) => (
        <FriendLiveSpaceJoinFor
          spaceId={spaceId}
          hostAccountId={props.hostAccountId}
          prominent={props.prominent}
        />
      )}
    </Show>
  );
}
