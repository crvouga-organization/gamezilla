import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { OpeningContent } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BootLoadingShell } from './boot-loading-shell';

export type IdentityBootScreenViewProps = {
  /** `pending` while the local identity binds; `stuck` past its deadline. */
  readonly status: 'pending' | 'stuck';
  readonly onReload: () => void;
};

/**
 * Boot while this device's account loads, presentational: the boot loading
 * shell, or — once binding outlives its deadline — a failure with Reload.
 * `IdentityBootPending` owns the deadline.
 */
export function IdentityBootScreenView(
  props: IdentityBootScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.status === 'stuck'} fallback={<BootLoadingShell />}>
      <OpeningContent>
        <Failure
          scope="page"
          title={<Trans>App failed to start</Trans>}
          body={
            <Trans>
              Your account could not be loaded. Check your connection and reload
              the app.
            </Trans>
          }
          retry={{ label: t`Reload app`, onClick: () => props.onReload() }}
        />
      </OpeningContent>
    </Show>
  );
}
