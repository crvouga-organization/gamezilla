import { useSignInModal } from '@libs/auth-client-ts/auth-modals-context';
import { useDecisionRead } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useMyProfileId } from '@libs/profile-client-ts/public-use-my-profile-id';
import { useProfileRow } from '@libs/profile-client-ts/public-use-profile-row';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export function LobbyAccountActionView(props: {
  canUseFriends: boolean | null;
  needsName: boolean;
  signIn: () => void;
  chooseName: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={
        props.canUseFriends === false ||
        (props.canUseFriends && props.needsName)
      }
    >
      <Collection scope="sequence">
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
              : t`Play as a guest now, or sign in to add friends and play across devices.`
          }
          run={() =>
            props.canUseFriends ? props.chooseName() : props.signIn()
          }
        />
      </Collection>
    </Show>
  );
}

export function LobbyAccountAction(): JSX.Element {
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
      signIn={signIn.open}
      chooseName={() => router.push('/profile/handle')}
    />
  );
}
