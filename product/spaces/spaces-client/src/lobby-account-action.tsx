import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useSignInModal } from '@product/auth-client/auth-modals-context';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useMyProfileId } from '@product/profile-client/public-use-my-profile-id';
import { useProfileRow } from '@product/profile-client/public-use-profile-row';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export function LobbyAccountActionView(props: {
  canUseFriends: boolean | null;
  needsName: boolean;
  /** An empty lobby centers its message above this row, so the row keeps its room while the answer is unknown. */
  keepsRoom?: boolean | undefined;
  signIn: () => void;
  chooseName: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const offered = (): boolean =>
    props.canUseFriends === false ||
    (props.canUseFriends === true && props.needsName);
  return (
    <Show when={props.keepsRoom === true || offered()}>
      <Collection scope="sequence" withheld={!offered()}>
        <Entry
          behavior="perform"
          dataSet={{
            testid: props.canUseFriends
              ? 'lobby-complete-profile'
              : 'lobby-sign-in',
          }}
          title={
            props.canUseFriends
              ? t`Complete your profile`
              : t`Sign in to save your progress`
          }
          description={
            props.canUseFriends
              ? t`Choose a username your friends will recognize.`
              : t`Add friends and play across devices.`
          }
          run={() =>
            props.canUseFriends ? props.chooseName() : props.signIn()
          }
        />
      </Collection>
    </Show>
  );
}

export function LobbyAccountAction(props: {
  readonly keepsRoom: boolean;
}): JSX.Element {
  const access = useDecisionRead(PERMISSION.friendsUse);
  const canUseFriends = () => {
    if (access.isLoading()) return null;
    const decision = access.decision();
    if (decision.allowed) return true;
    return decision.reason === 'requires_account' ? false : null;
  };
  const signIn = useSignInModal();
  const router = useRouter();
  const id = useMyProfileId();
  const profile = useProfileRow(id);
  return (
    <LobbyAccountActionView
      canUseFriends={canUseFriends()}
      needsName={
        profile.row()?.id === id() &&
        profile.row()?.username_changed_at === null
      }
      keepsRoom={props.keepsRoom}
      signIn={signIn.open}
      chooseName={() => router.push('/profile/handle')}
    />
  );
}
