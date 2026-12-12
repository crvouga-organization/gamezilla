import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { usernameLabel } from '@libs/moderation-shared-ts/display';
import type { UserWritten } from '@libs/moderation-shared-ts/user-written';
import {
  Identity,
  type IdentityPurpose,
} from '@pkgs/ui-root-client-ts/semantic-identity';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

export type UserUsernameViewProps = {
  readonly profileId: string;
  readonly username: UserWritten<'username'> | null;
  readonly isBot: boolean;
  readonly purpose?: IdentityPurpose | undefined;
  readonly withAt?: boolean | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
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
      testId={props.dataSet?.['testid']}
    />
  );
}
