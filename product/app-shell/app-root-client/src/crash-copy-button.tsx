import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import type { JSX } from '@solidjs/web';

/**
 * "Copy error". How the copy went is a toast, said by the caller that does
 * the copying; the button only waits while it is under way.
 */
export function CrashCopyButton(props: {
  readonly copying: boolean;
  readonly onCopy: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="support"
      label={t`Copy error`}
      task="copy"
      pending={props.copying}
      run={() => props.onCopy()}
    />
  );
}
