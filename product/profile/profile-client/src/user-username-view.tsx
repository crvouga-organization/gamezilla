import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import type { UserWritten } from '@product/moderation-shared/user-written';
import {
  Identity,
  type IdentityPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

export type UserUsernameViewProps = {
  readonly profileId: string;
  readonly username: UserWritten<'username'> | null;
  readonly isBot: boolean;
  readonly purpose?: IdentityPurpose | undefined;
  readonly withAt?: boolean | undefined;
  readonly testId?: string | undefined;
};

/** Apply moderation before exposing the handle to the identity renderer. */
export function UserUsernameView(props: UserUsernameViewProps): JSX.Element {
  const moderation = useModeration();
  const label = createMemo(() =>
    usernameLabel(moderation(), props.username, props.profileId, {
      withAt: props.withAt ?? true,
    })
  );
  return (
    <Identity
      purpose={props.purpose}
      name={label()}
      automationId={props.isBot ? props.profileId : undefined}
      testId={props.testId}
    />
  );
}
