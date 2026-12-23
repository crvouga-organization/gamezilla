import type {
  ClientConfigDbRow,
  ClientRuntimeConfig,
} from '@product/app-config-shared/parse-client-config';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Diagnostic,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

function onOff(enabled: boolean, on: string, off: string): string {
  return enabled ? on : off;
}

export type ClientConfigScreenViewProps = {
  /** `loading` until the local SQL watch has hydrated. */
  readonly status: 'loading' | 'ready';
  /** Parsed runtime config (defaults when no rows are synced yet). */
  readonly config: ClientRuntimeConfig;
  /** Synced rows for the runtime settings shown on this device. */
  readonly rows: readonly ClientConfigDbRow[];
};

function configSnapshotJson(
  config: ClientRuntimeConfig,
  rows: readonly ClientConfigDbRow[]
): string {
  return JSON.stringify(
    {
      parsed: config,
      rows: rows
        .filter((r) => Object.hasOwn(config, r.id))
        .map((r) => ({
          id: r.id,
          value: r.value,
        })),
    },
    null,
    2
  );
}

function ClientConfigSnapshot(props: {
  readonly config: ClientConfigScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <CollectionContext>
      <Narrative purpose="label" meaning="inactive">
        <Trans>Snapshot (JSON)</Trans>
      </Narrative>
      <Diagnostic context="report" name={t`Snapshot (JSON)`}>
        {configSnapshotJson(props.config.config, props.config.rows)}
      </Diagnostic>
    </CollectionContext>
  );
}

function ServerValuesNote(props: { readonly synced: boolean }): JSX.Element {
  return (
    <Show
      when={props.synced}
      fallback={
        <Trans>
          Nothing has arrived from the server yet. These are the defaults.
        </Trans>
      }
    >
      <Trans>
        Set on the server and the same on every device. They can’t be changed
        here.
      </Trans>
    </Show>
  );
}

function ClientConfigEntityCard(props: {
  readonly config: ClientConfigScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.config.status === 'ready'}
      fallback={
        <Loading
          scope="page"
          caption={<Trans>Loading app configuration…</Trans>}
        />
      }
    >
      <Section purpose="directory">
        <Collection
          scope="topic"
          title={<Trans>From the server</Trans>}
          note={<ServerValuesNote synced={props.config.rows.length > 0} />}
        >
          <Entry
            behavior="read"
            title={<Trans>Google sign-in</Trans>}
            value={onOff(props.config.config.google_enabled, t`On`, t`Off`)}
            description={props.config.config.google_web_client_id ?? undefined}
          />
          <Entry
            behavior="read"
            title={<Trans>Billing</Trans>}
            value={onOff(props.config.config.billing_enabled, t`On`, t`Off`)}
          />
          <Entry
            behavior="read"
            title={<Trans>Text to speech</Trans>}
            value={onOff(props.config.config.tts_enabled, t`On`, t`Off`)}
          />
          <Entry
            behavior="read"
            title={<Trans>Live updates</Trans>}
            value={props.config.config.pubsub_url ?? t`Not set`}
          />
        </Collection>
        <ClientConfigSnapshot config={props.config} />
      </Section>
    </Show>
  );
}

/**
 * `/more/client-config`, presentational: the synced runtime configuration as
 * one list to scan and a JSON snapshot to copy, or a loading state until
 * local SQLite hydrates. `ClientConfigScreen` reads the rows.
 */
export function ClientConfigScreenView(
  props: ClientConfigScreenViewProps
): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="client-config"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        {
          name: <Trans>Connection status</Trans>,
          href: '/more/troubleshooting',
        },
        { name: <Trans>App configuration</Trans> },
      ]}
    >
      <ClientConfigEntityCard config={props} />
    </Page>
  );
}
