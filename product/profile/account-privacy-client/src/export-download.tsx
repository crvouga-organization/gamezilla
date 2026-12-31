import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import {
  Destination,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';

import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Alert,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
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
  readonly href: string | null;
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

type ExportTexts = { readonly summary: string; readonly detail: string };

function sameFiles(a: ExportTexts | null, b: ExportTexts | null): boolean {
  return a?.summary === b?.summary && a?.detail === b?.detail;
}

function useDownloads(
  state: Accessor<ExportDownloadState>
): Accessor<DownloadLinks | null> {
  const source = createMemo(
    (): ExportTexts | null => {
      const current = state();
      return current.kind === 'ready'
        ? { summary: current.summary, detail: current.detail }
        : null;
    },
    { equals: sameFiles }
  );
  const inline = createMemo(() => {
    const files = source();
    return files === null ? null : inlineDownloads(files);
  });
  const [prepared, setPrepared] = createSignal<{
    source: ExportTexts;
    links: DownloadLinks;
  } | null>(null);
  createSteadyEffect(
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

function ExportFiles(props: {
  readonly links: DownloadLinks | null;
  readonly readyAt: string | null | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const { i18n } = useLinguiRuntime();
  const until = (): string | null => {
    const ms = timestampMs(props.readyAt);
    return ms === null
      ? null
      : formatPrivacyMoment(ms + EXPORT_DOWNLOADABLE_MS, i18n().locale);
  };
  return (
    <Section
      purpose="description"
      testId={props.links ? 'privacy-export-ready' : 'privacy-export-arriving'}
    >
      <Narrative
        purpose="label"
        update="event"
        meaning={props.links ? 'success' : undefined}
      >
        {props.links ? t`Your export is ready` : t`Getting your export…`}
      </Narrative>
      <ExportFile
        href={props.links?.summary ?? null}
        testId="privacy-export-summary"
        file="personal-data-summary.txt"
        name={<Trans>Download readable summary</Trans>}
        contents={<Trans>A text file to read yourself.</Trans>}
      />
      <ExportFile
        href={props.links?.detail ?? null}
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
  );
}

const WITH_FILES: ReadonlySet<ExportDownloadState['kind']> = new Set<
  ExportDownloadState['kind']
>(['arriving', 'ready']);

/**
 * The export's download area: its links, or why there are none. While its
 * files are on their way the links already have their place, so that what
 * follows never moves.
 */
export function ExportDownload(props: {
  readonly state: ExportDownloadState;
  /** When the export became ready, for the day its downloads stop. */
  readonly readyAt?: string | null | undefined;
}): JSX.Element {
  const downloads = useDownloads(() => props.state);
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
      <Match when={WITH_FILES.has(props.state.kind)}>
        <ExportFiles links={downloads()} readyAt={props.readyAt} />
      </Match>
    </Switch>
  );
}
