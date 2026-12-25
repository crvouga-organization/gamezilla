import { t } from '@lingui/core/macro';
import {
  Identity,
  type IdentityPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { useDeletedAccount } from './use-deleted-account';
import { useProfileFields } from './use-profile-column';
import { UserUsernameView } from './user-username-view';

export type UserUsernameProps = {
  /** Profile entity id (account or install id). `null` renders nothing. */
  profileId: string | null;
  purpose?: IdentityPurpose | undefined;
  /** When true, prefix with `@` (never on a masked alias). Default true. */
  withAt?: boolean | undefined;
  testId?: string | undefined;
};

/**
 * Renders the persisted username for a profile id from SQLite, as the
 * moderation policy lets others see it (a masked name shows its alias).
 * Returns `null` when no profile id is supplied; renders an empty text when
 * the row hasn't synced (so layout positioning stays stable). Someone who
 * deleted their account is named as that.
 */
export function UserUsername(props: UserUsernameProps): JSX.Element {
  const profileId = () => (props.profileId === null ? null : props.profileId);
  return (
    <Show when={profileId()} keyed>
      {(id) => (
        <UserUsernameInner
          profileId={id}
          withAt={props.withAt ?? true}
          purpose={props.purpose}
          testId={props.testId}
        />
      )}
    </Show>
  );
}

type InnerProps = Omit<UserUsernameProps, 'profileId' | 'withAt'> & {
  profileId: string;
  withAt: boolean;
};

function UserUsernameInner(props: InnerProps): JSX.Element {
  const profile = useProfileFields(() => props.profileId);
  const username = createMemo(profile.username);
  const view = () => (
    <UserUsernameView
      profileId={props.profileId}
      username={username()}
      isBot={profile.column('accountKind') === 'synthetic'}
      withAt={props.withAt}
      purpose={props.purpose}
      testId={props.testId}
    />
  );
  return (
    <Show when={profile.missing()} fallback={view()}>
      <MissingName
        profileId={props.profileId}
        purpose={props.purpose}
        testId={props.testId}
        otherwise={view()}
      />
    </Show>
  );
}

function MissingName(props: {
  readonly profileId: string;
  readonly purpose: IdentityPurpose | undefined;
  readonly testId: string | undefined;
  readonly otherwise: JSX.Element;
}): JSX.Element {
  const deleted = useDeletedAccount(() => props.profileId);
  return (
    <Show when={deleted()} fallback={props.otherwise}>
      <Identity
        purpose={props.purpose}
        name={t`Deleted account`}
        testId={props.testId}
      />
    </Show>
  );
}
