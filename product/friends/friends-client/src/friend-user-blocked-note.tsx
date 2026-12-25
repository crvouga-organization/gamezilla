import { Trans } from '@platform/lingui-solid-client/macro';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';

/**
 * Why a profile the person blocked shows nothing but a name, under the
 * identity: what the block does and that Unblock undoes it. Someone who
 * was blocked never sees this: they are not told.
 */
export function FriendUserBlockedNote(props: {
  /** The person as the screen names them. */
  readonly name: string;
}): JSX.Element {
  return (
    <Alert severity="neutral" dataSet={{ testid: 'friend-profile-blocked' }}>
      <Trans>
        You blocked {props.name}. They can't find you or send you friend
        requests, and you don't see their profile. Unblock to undo this.
      </Trans>
    </Alert>
  );
}
