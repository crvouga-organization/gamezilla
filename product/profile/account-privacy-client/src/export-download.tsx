import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import {
  Destination,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';

import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Alert,
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Match,
  Show,
  Switch,
} from 'solid-js';
import {
  type DownloadLinks,
  inlineDownloads,
  prepareDownloads,
} from './prepare-downloads';
import {
  EXPORT_DOWNLOADABLE_MS,
  formatPrivacyMoment,
  timestampMs,
} from './privacy-dates';
import type { ExportDownloadState } from './privacy-export-state';

function ExportFile(props: {
  readonly href: string;
  readonly file: string;
  readonly testId: string;
  readonly name: JSX.Element;
  readonly contents: JSX.Element;
}): JSX.Element {
  return (
    <Section purpose="unit">
      <Destination
        purpose="download"
        href={props.href}
        testId={props.testId}
        file={props.file}
      >
        {props.name}
      </Destination>
      <Narrative purpose="metadata">{props.contents}</Narrative>
    </Section>
  );
}

function useDownloads(props: {
  readonly summary: string;
  readonly detail: string;
}) {
  const source = createMemo(() => ({
    summary: props.summary,
    detail: props.detail,
  }));
  const inline = createMemo(() => inlineDownloads(source()));
  const [prepared, setPrepared] = createSignal<{
    source: ReturnType<typeof source>;
    links: DownloadLinks;
  } | null>(null);
  createEffect(
    () => (inline() ? null : source()),
    (files) => {
      if (!files) return;
      const controller = new AbortController();
      let links: DownloadLinks | null = null;
      void prepareDownloads(files, controller.signal).then((result) => {
        if (!result) return;
        if (controller.signal.aborted) return result.release();
        links = result;
        setPrepared({ source: files, links });
      });
      return () => {
        controller.abort();
        links?.release();
        setPrepared(null);
      };
    }
  );
  return () => {
    const current = prepared();
    return inline() ?? (current?.source === source() ? current.links : null);
  };
}

function ExportReady(props: {
  readonly summary: string;
  readonly detail: string;
  readonly readyAt: string | null | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const { i18n } = useLinguiRuntime();
  const downloads = useDownloads(props);
  const until = (): string | null => {
    const ms = timestampMs(props.readyAt);
    return ms === null
      ? null
      : formatPrivacyMoment(ms + EXPORT_DOWNLOADABLE_MS, i18n().locale);
  };
  return (
    <Show when={downloads()} fallback={<ExportArriving />}>
      {(links) => (
        <Section purpose="description" testId="privacy-export-ready">
          <Narrative purpose="label" meaning="success">
            <Trans>Your export is ready</Trans>
          </Narrative>
          <ExportFile
            href={links().summary}
            testId="privacy-export-summary"
            file="personal-data-summary.txt"
            name={<Trans>Download readable summary</Trans>}
            contents={<Trans>A text file to read yourself.</Trans>}
          />
          <ExportFile
            href={links().detail}
            testId="privacy-export-detail"
            file="personal-data.json"
            name={<Trans>Download reusable detail</Trans>}
            contents={<Trans>A JSON file other tools can read.</Trans>}
          />
          <Narrative purpose="explanation">
            <Trans>
              Downloads are private to your recently proven account and expire 7
              days after becoming ready.
            </Trans>
          </Narrative>
          <Show when={until()}>
            {(moment) => (
              <Narrative purpose="explanation" testId="privacy-export-until">
                {t`Available until ${moment()}`}
              </Narrative>
            )}
          </Show>
        </Section>
      )}
    </Show>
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
  /** When the export became ready, for the day its downloads stop. */
  readonly readyAt?: string | null | undefined;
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
          <ExportReady
            summary={ready().summary}
            detail={ready().detail}
            readyAt={props.readyAt}
          />
        )}
      </Match>
    </Switch>
  );
}
