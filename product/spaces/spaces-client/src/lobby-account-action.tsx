import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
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
