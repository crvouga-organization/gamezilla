import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Edit, Field } from '@platform/ui-semantic-client/semantic-field';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import { useModeration } from '@product/moderation-client/moderation-context';
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  validateUsername,
} from '@product/profile-shared/username';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  createUniqueId,
  flush,
  Show,
} from 'solid-js';
import {
  type UsernameChange,
  UsernameChangeFeedbackView,
} from './username-change-feedback-view';
import { useUsernameErrorText } from './username-error-label';

export type UsernameRefusal = { readonly code: string };

export type ProfileHandleScreenViewProps = {
  /** The username draft in the field. */
  readonly value: string;
  /** The alias others see while the saved username is no longer allowed. */
  readonly standInName: string | null;
  /** Why the last save was refused (its server code), or null. */
  readonly saveError: UsernameRefusal | null;
  /** False until the session has a profile to save to. */
  readonly canSave: boolean;
  /** Refreshes profile data without submitting the draft. */
  readonly onCheckProfile?: () => Promise<void>;
  /** The last username change, while it is shared or after it was refused. */
  readonly usernameChange: UsernameChange | null;
  readonly onValueChange: (value: string) => void;
  /** Queues the draft, or resolves with why it is refused. Sync outcomes arrive through the props. */
  readonly onSave: () => Promise<UsernameRefusal | null>;
  readonly onCancel: () => void;
};

const DRAFT_REFUSAL_CODES = {
  too_long: 'USERNAME_TOO_LONG',
  invalid_format: 'USERNAME_INVALID_FORMAT',
} as const;

function useDraftRefusal(props: ProfileHandleScreenViewProps) {
  const { t } = useLingui();
  const moderation = useModeration();
  const errorText = useUsernameErrorText();
  return createMemo(() => {
    const problem = validateUsername(props.value.toLowerCase(), moderation());
    if (problem === 'too_long' || problem === 'invalid_format')
      return errorText({ code: DRAFT_REFUSAL_CODES[problem] });
    if (problem !== 'blocked') return undefined;
    const alias = props.standInName;
    return alias === null
      ? t`That username is not allowed`
      : t`That username is not allowed. Other people see you as ${alias} until you choose a new username`;
  });
}

function useUsernameHints(props: ProfileHandleScreenViewProps) {
  const { t } = useLingui();
  const errorText = useUsernameErrorText();
  const draftRefusal = useDraftRefusal(props);
  const helperText = createMemo(() => {
    const alias = props.standInName;
    if (alias === null) return undefined;
    return t`Other people see you as ${alias} until you choose a new username`;
  });
  const error = createMemo(() => {
    const refused = draftRefusal();
    if (refused !== undefined) return refused;
    const refusal =
      props.saveError ??
      (props.usernameChange?.status === 'rejected'
        ? props.usernameChange
        : null);
    return refusal ? errorText(refusal) : undefined;
  });
  return { error, helperText };
}

type UsernameHints = ReturnType<typeof useUsernameHints>;

type UsernameCardProps = Pick<
  ProfileHandleScreenViewProps,
  'value' | 'onValueChange' | 'usernameChange'
> & {
  readonly hints: UsernameHints;
  readonly profileNotice: string | undefined;
};

function UsernameCard(props: UsernameCardProps): JSX.Element {
  const { t } = useLingui();
  const rulesId = createUniqueId();
  const noticeId = createUniqueId();
  return (
    <Task>
      <Section purpose="preference">
        <Field
          meaning="username"
          label={<Trans>Username</Trans>}
          describedBy={props.profileNotice ? `${noticeId} ${rulesId}` : rulesId}
          value={props.value}
          onEdit={(value) => props.onValueChange(value)}
          errorTestId={Handles.profileUsernameRefusal}
          error={props.hints.error()}
          help={props.hints.helperText()}
          placeholder={t`your_handle`}
          dataSet={{ testid: Handles.profileUsernameInput }}
        />
        <Show when={props.profileNotice}>
          <Narrative purpose="annotation" id={noticeId} update="event">
            {props.profileNotice}
          </Narrative>
        </Show>
        <Narrative
          purpose="annotation"
          testId="profile-username-rules"
          id={rulesId}
        >
          <Trans>
            {USERNAME_MIN_LENGTH} to {USERNAME_MAX_LENGTH} letters, numbers, or
            underscores (_). Saved in lowercase.
          </Trans>
        </Narrative>
        <Narrative purpose="annotation" testId="profile-username-change-limit">
          <Trans>Your friends and your profile link stay the same.</Trans>
        </Narrative>
      </Section>
      <UsernameChangeFeedbackView change={props.usernameChange} />
    </Task>
  );
}

function useProfileCheck(props: ProfileHandleScreenViewProps) {
  const { t } = useLingui();
  const [outcome, setOutcome] = createSignal<
    'checking' | 'missing' | 'failed'
  >();
  const notice = () => {
    if (outcome() === 'checking') return t`Checking your profile…`;
    if (props.canSave || props.usernameChange?.status === 'pending')
      return undefined;
    if (outcome() === 'failed')
      return t`Couldn’t check your profile. Your draft is still here. Try again.`;
    return outcome() === 'missing'
      ? t`Your profile still isn’t ready. Keep this draft open and check again.`
      : t`Your profile isn’t ready. You can keep editing here.`;
  };
  const run = async () => {
    setOutcome('checking');
    try {
      await props.onCheckProfile?.();
      setOutcome(props.canSave ? undefined : 'missing');
    } catch {
      setOutcome('failed');
    }
    return 'handled' as const;
  };
  return {
    notice,
    run,
    offered: () =>
      outcome() === 'checking' || (!props.canSave && !!props.onCheckProfile),
  };
}

/**
 * `/profile/handle`, presentational: the username field with its rules and
 * how often it can change stated before any error, as-you-type refusals for
 * characters, length and names that are not allowed, Save / Cancel and the
 * last change's outcome.
 * `ProfileHandleScreen` wires the draft and the save mutation.
 */
export function ProfileHandleScreenView(
  props: ProfileHandleScreenViewProps
): JSX.Element {
  const hints = useUsernameHints(props);
  const { t } = useLingui();
  const report = useOutcome();
  const check = useProfileCheck(props);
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
        label: check.offered() ? t`Check profile` : t`Save`,
        pending: check.offered() ? t`Checking…` : t`Saving…`,
        failure: t`Couldn't save`,
        async run() {
          if (!props.canSave) return check.run();
          const alreadySaid = hints.error();
          const refusal = await props.onSave();
          flush();
          const says = hints.error();
          if (refusal !== null && says !== undefined && says === alreadySaid)
            report({ result: 'failed', message: says });
          return 'handled' as const;
        },
        get allowed() {
          return (
            (props.canSave || check.offered()) &&
            props.usernameChange?.status !== 'pending'
          );
        },
        dataSet: { testid: Handles.profileUsernameSave },
      }}
    >
      <UsernameCard
        value={props.value}
        onValueChange={props.onValueChange}
        usernameChange={props.usernameChange}
        hints={hints}
        profileNotice={check.notice()}
      />
    </Edit>
  );
}
