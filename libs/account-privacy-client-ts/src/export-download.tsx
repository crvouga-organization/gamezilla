import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Destination,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';

import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import {
  Alert,
  Loading,
  Restriction,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import type { ExportDownloadState } from './privacy-export-state';

function ExportReady(props: {
  readonly summary: string;
  readonly detail: string;
}): JSX.Element {
  return (
    <Section purpose="description" testId="privacy-export-ready">
      <Narrative purpose="body">
        <Trans>
          Your export is ready. Downloads are private to your recently proven
          account and expire 7 days after becoming ready.
        </Trans>
      </Narrative>
      <Destination
        purpose="download"
        href={`data:text/plain;charset=utf-8,${encodeURIComponent(props.summary)}`}
        testId="privacy-export-summary"
        file="personal-data-summary.txt"
      >
        <Trans>Download readable summary</Trans>
      </Destination>
      <Destination
        purpose="download"
        href={`data:application/json;charset=utf-8,${encodeURIComponent(props.detail)}`}
        testId="privacy-export-detail"
        file="personal-data.json"
      >
        <Trans>Download reusable detail</Trans>
      </Destination>
    </Section>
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
        {(denial) => <Restriction denial={denial()} scope="task" />}
      </Match>
      <Match when={props.state.kind === 'ready' ? props.state : undefined}>
        {(ready) => (
          <ExportReady summary={ready().summary} detail={ready().detail} />
        )}
      </Match>
    </Switch>
  );
}
