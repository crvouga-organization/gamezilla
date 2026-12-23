import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Failure } from '@platform/ui-semantic-client/semantic-state';
import { OpeningContent } from '@platform/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BootLoadingShell } from './boot-loading-shell';
import { ReportBugAction } from './recovery-support';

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
        <Region purpose="recovery">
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
                <ReportBugAction onReportBug={props.onReportBug} />
              </Section>
            }
          />
        </Region>
      </OpeningContent>
    </Show>
  );
}
