import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { BlockingSurface } from '@pkgs/ui-root-client-ts/blocking-surface';
import type { JSX } from '@solidjs/web';
import type { Operation } from './semantic-action';
import { Loading } from './semantic-state';

export function PaymentHandoff(props: { operation: Operation }): JSX.Element {
  const { t } = useLingui();
  return (
    <BlockingSurface
      visible={props.operation.phase() === 'loading'}
      label={t`Opening payment provider`}
      onRequestClose={() => undefined}
      busy
    >
      <Loading scope="page" caption={t`Opening payment provider…`} />
    </BlockingSurface>
  );
}
