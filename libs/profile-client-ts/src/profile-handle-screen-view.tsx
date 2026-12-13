import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@libs/profile-shared-ts/username';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Edit, Field } from '@pkgs/ui-semantic-client-ts/semantic-field';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';

import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId } from 'solid-js';
import {
  type UsernameChange,
  UsernameChangeFeedbackView,
} from './username-change-feedback-view';
import { useUsernameErrorText } from './username-error-label';

export type ProfileHandleScreenViewProps = {
  /** The username draft in the field. */
  readonly value: string;
  /** The alias others see while the saved username is no longer allowed. */
  readonly standInName: string | null;
  /** Why the last save was refused (its server code), or null. */
  readonly saveError: { readonly code: string } | null;
  /** False until the session has a profile to save to. */
  readonly canSave: boolean;
  /** The last username change, while it is shared or after it was refused. */
  readonly usernameChange: UsernameChange | null;
  readonly onValueChange: (value: string) => void;
  /** Saves the draft; rejects when the change is refused. */
  readonly onSave: () => Promise<void>;
  readonly onCancel: () => void;
};

function useUsernameHints(props: ProfileHandleScreenViewProps) {
  const { t } = useLingui();
  const moderation = useModeration();
  const helperText = createMemo(() => {
    const alias = props.standInName;
    if (alias === null) return undefined;
    return t`Other people see you as ${alias} until you choose a new username`;
  });
  const error = createMemo(() => {
    if (
      moderation().checkWrite('username', props.value.trim().toLowerCase())
        .allowed
    )
      return undefined;
    const alias = props.standInName;
    return alias === null
      ? t`That username is not allowed`
      : t`That username is not allowed. Other people see you as ${alias} until you choose a new username`;
  });
  return { error, helperText };
}

type UsernameHints = ReturnType<typeof useUsernameHints>;

type UsernameCardProps = Pick<
  ProfileHandleScreenViewProps,
  'value' | 'onValueChange' | 'usernameChange'
> & {
  readonly hints: UsernameHints;
};

function UsernameCard(props: UsernameCardProps): JSX.Element {
  const { t } = useLingui();
  const rulesId = createUniqueId();
  return (
    <Task>
      <Section purpose="preference">
        <Field
          meaning="username"
          label={<Trans>Username</Trans>}
          describedBy={rulesId}
          value={props.value}
          onEdit={(value) => props.onValueChange(value)}
          error={props.hints.error()}
          help={props.hints.helperText()}
          placeholder={t`your_handle`}
          dataSet={{ testid: Handles.profileUsernameInput }}
        />
        <Narrative
          purpose="annotation"
          testId="profile-username-rules"
          id={rulesId}
        >
          <Trans>
            {USERNAME_MIN_LENGTH} to {USERNAME_MAX_LENGTH} letters, numbers or
            _. Saved in lowercase.
          </Trans>
        </Narrative>
      </Section>
      <UsernameChangeFeedbackView change={props.usernameChange} />
    </Task>
  );
}

/**
 * `/profile/handle`, presentational: the username field with its rules,
 * as-you-type moderation, Save / Cancel and the last change's outcome.
 * `ProfileHandleScreen` wires the draft and the save mutation.
 */
export function ProfileHandleScreenView(
  props: ProfileHandleScreenViewProps
): JSX.Element {
  const hints = useUsernameHints(props);
  const { t } = useLingui();
  const errorText = useUsernameErrorText();
  return (
    <Edit
      subject="username"
      route="profile-handle"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Edit profile</Trans>, href: '/profile/edit' },
        { name: <Trans>Username</Trans> },
      ]}
      cancel={{
        label: <Trans>Cancel</Trans>,
        run: () => props.onCancel(),
        dataSet: { testid: Handles.profileUsernameCancel },
      }}
      save={{
        label: <Trans>Save</Trans>,
        pending: <Trans>Saving…</Trans>,
        success: t`Saved`,
        get failure() {
          return errorText(props.saveError);
        },
        run: () => props.onSave(),
        get allowed() {
          return props.canSave;
        },
        dataSet: { testid: Handles.profileUsernameSave },
      }}
    >
      <UsernameCard
        value={props.value}
        onValueChange={props.onValueChange}
        usernameChange={props.usernameChange}
        hints={hints}
      />
    </Edit>
  );
}
