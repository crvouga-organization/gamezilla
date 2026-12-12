import { DenialSurfaceView } from '@libs/permissions-client-ts/denial-surface-view';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import { TextLink } from '@pkgs/ui-root-client-ts/text-link';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import type { ExportDownloadState } from './privacy-export-state';

function ExportReady(props: {
  readonly summary: string;
  readonly detail: string;
}): JSX.Element {
  return (
    <StackVertical gap="sm" testId="privacy-export-ready">
      <Narrative purpose="body">
        <Trans>
          Your export is ready. Downloads are private to your recently proven
          account and expire 7 days after becoming ready.
        </Trans>
      </Narrative>
      <TextLink
        variant="standalone"
        testId="privacy-export-summary"
        download="personal-data-summary.txt"
        href={`data:text/plain;charset=utf-8,${encodeURIComponent(props.summary)}`}
      >
        <Trans>Download readable summary</Trans>
      </TextLink>
      <TextLink
        variant="standalone"
        testId="privacy-export-detail"
        download="personal-data.json"
        href={`data:application/json;charset=utf-8,${encodeURIComponent(props.detail)}`}
      >
        <Trans>Download reusable detail</Trans>
      </TextLink>
    </StackVertical>
  );
}

function ExportArriving(): JSX.Element {
  const { t } = useLingui();
  return (
    <Loading
      scope="section"
      caption={t`Your export is ready. Getting its downloads onto this device…`}
      dataSet={{ testid: 'privacy-export-arriving' }}
    />
  );
}

/** The export's download area: its links, or why there are none. */
export function ExportDownload(props: {
  readonly state: ExportDownloadState;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.state.kind === 'ownerDenied'}>
        <Alert
          severity="warning"
          dataSet={{ testid: 'privacy-export-owner-denial' }}
        >
          <Trans>
            This export belongs to another account and cannot be downloaded.
          </Trans>
        </Alert>
      </Match>
      <Match when={props.state.kind === 'arriving'}>
        <ExportArriving />
      </Match>
      <Match when={props.state.kind === 'expired'}>
        <Narrative purpose="explanation" testId="privacy-export-expired">
          <Trans>The export has expired. Ask for a new one.</Trans>
        </Narrative>
      </Match>
      <Match
        when={props.state.kind === 'denied' ? props.state.denial : undefined}
      >
        {(denial) => <DenialSurfaceView denial={denial()} variant="compact" />}
      </Match>
      <Match when={props.state.kind === 'ready' ? props.state : undefined}>
        {(ready) => (
          <ExportReady summary={ready().summary} detail={ready().detail} />
        )}
      </Match>
    </Switch>
  );
}
