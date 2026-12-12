import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { BlockingSurface } from '@pkgs/ui-root-client-ts/blocking-surface';
import { type Operation } from '@pkgs/ui-root-client-ts/semantic-action';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';

/**
 * Keeps checkout and portal handoffs isolated from other app actions while
 * the payment provider's page is being opened. It only waits: a handoff that
 * fails closes it and a toast says what did not happen, with a way to try
 * again.
 */
export function BillingDeparture(props: { button: Operation }): JSX.Element {
  const { t } = useLingui();
  return (
    <BlockingSurface
      visible={props.button.phase() === 'loading'}
      label={t`Opening payment provider`}
      onRequestClose={() => undefined}
      busy
    >
      <Loading scope="page" caption={t`Opening payment provider…`} />
    </BlockingSurface>
  );
}
