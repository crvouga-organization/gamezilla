import { Handles } from '@libs/test-ids-shared-ts/handles';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { MailIcon } from '@pkgs/ui-root-client-ts/icons';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { useSignInCapabilities } from './sign-in-capabilities-context';

/**
 * Opens {@link EmailSignInSurface}; the form never shares a surface.
 *
 * Email sign-in exists for Synthetic Users only, so this renders nothing
 * unless the device's own capability turns it on. Every place that offers
 * email goes through this button: a person's app never shows one.
 */
export function ContinueWithEmailButton(props: {
  onClick: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const capabilities = useSignInCapabilities();
  return (
    <Show when={capabilities.email}>
      <Action
        purpose="alternative"
        label={t`Continue with email`}
        icon={MailIcon}
        run={props.onClick}
        dataSet={{ testid: Handles.authMethodEmail }}
      />
    </Show>
  );
}
