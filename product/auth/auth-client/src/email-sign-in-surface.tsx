import { useLingui } from '@platform/lingui-solid-client/macro';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { EmailSignInForm } from './email-sign-in-form';
import { useEmailSignIn } from './use-email-sign-in';

/** Signing in by email: a sheet on a phone, a dialog on a wide window. */
export function EmailSignInSurface(props: {
  visible: boolean;
  onClose: () => void;
  start: (runner: () => Promise<void>) => Promise<void>;
  /** Set when signing in proves an existing account to attach a new method. */
  pendingLink: string | null;
}): JSX.Element {
  const { t } = useLingui();
  const createForm = () =>
    useEmailSignIn({
      visible: () => props.visible,
      start: (runner) => props.start(runner),
      pendingLink: () => props.pendingLink,
    });
  return (
    <Surface
      purpose="credentials"
      visible={props.visible}
      onClose={props.onClose}
      title={t`Continue with email`}
      taskId="email-sign-in"
    >
      <Show when={props.visible}>
        {(_visible) => {
          const form = createForm();
          return <EmailSignInForm form={form} />;
        }}
      </Show>
    </Surface>
  );
}
