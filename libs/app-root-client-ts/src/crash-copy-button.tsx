import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { CopyIcon } from '@pkgs/ui-root-client-ts/icons';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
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
      icon={CopyIcon}
      disabled={props.copying}
      run={() => props.onCopy()}
    />
  );
}
