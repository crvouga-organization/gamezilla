import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { openSpaceDetail } from '@product/spaces-client/space-routes';
import { useAddSpaceUser } from '@product/spaces-client/use-add-space-user';
import { useOwnSpace } from '@product/spaces-client/use-quick-play';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

type Play = (allowDeparture: () => void) => Promise<'declined' | undefined>;

export type InviteFriend = (
  userId: string,
  name: string,
  allowDeparture: () => void
) => ReturnType<Play>;

/** The same invitation on a profile or beside a friend's recent game. */
export function PlayWithFriendView(props: {
  /** The moderated name of the person to play with. */
  readonly name: string;
  /** Null keeps the button's place until it is known that they may be asked. */
  readonly play: Play | null;
  readonly rowId?: string;
}): JSX.Element {
  const { t } = useLingui();
  const operation = useOperation({
    operation: (allowDeparture) =>
      props.play?.(allowDeparture) ?? Promise.resolve('declined' as const),
    get labels() {
      return {
        idle: t`Play`,
        loading: t`Inviting…`,
        error: t`Couldn't start a game`,
      };
    },
  });
  return (
    <Action
      scope={props.rowId ? 'item' : 'turn'}
      purpose={props.rowId ? 'alternative' : 'primary'}
      operation={operation}
      disabled={props.play === null}
      name={
        operation.phase() === 'loading' ? undefined : t`Play with ${props.name}`
      }
      dataSet={{
        testid: props.rowId
          ? Handles.friendActivityPlay(props.rowId)
          : Handles.friendPlay,
      }}
    />
  );
}

export function usePlayWithFriend(): InviteFriend {
  const { t } = useLingui();
  const report = useOutcome();
  const router = useRouter();
  const ownSpace = useOwnSpace();
  const invite = useAddSpaceUser();
  let inviting = false;
  return async (userId, name, allowDeparture) => {
    if (inviting) return 'declined';
    inviting = true;
    try {
      const spaceId = await ownSpace();
      if (spaceId === null) return 'declined';
      await invite(spaceId, userId);
      allowDeparture();
      openSpaceDetail(router, spaceId);
      report({ result: 'completed', message: t`Invited ${name}` });
      return undefined;
    } finally {
      inviting = false;
    }
  };
}

export function PlayWithFriend(props: {
  readonly userId: string;
  readonly name: string;
}): JSX.Element {
  const invite = usePlayWithFriend();
  return (
    <PlayWithFriendView
      name={props.name}
      play={(allow) => invite(props.userId, props.name, allow)}
    />
  );
}
