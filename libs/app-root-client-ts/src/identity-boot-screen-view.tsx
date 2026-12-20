import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { OpeningContent } from '@pkgs/ui-shell-client-ts/opening';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BootLoadingShell } from './boot-loading-shell';

export type IdentityBootScreenViewProps = {
  /** `pending` while the local identity binds; `stuck` past its deadline. */
  readonly status: 'pending' | 'stuck';
  readonly onReload: () => void;
  /** Open a bug report; it runs apart from the app that failed to start. */
  readonly onReportBug: () => void;
};

/**
 * Boot while this device's account loads, presentational: the boot loading
 * shell, or — once binding outlives its deadline — a failure that says nothing
 * saved is lost, with Reload app and a way to send feedback.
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
          title={<Trans>Couldn’t load your account</Trans>}
          body={
            <Trans>
              Check your connection, then reload. Everything saved on this
              device is kept.
            </Trans>
          }
          retry={{ label: t`Reload app`, onClick: () => props.onReload() }}
          details={
            <Section purpose="prompt">
              <Action
                purpose="support"
                label={t`Send feedback`}
                task="report"
                run={() => props.onReportBug()}
              />
            </Section>
          }
        />
      </OpeningContent>
    </Show>
  );
}
