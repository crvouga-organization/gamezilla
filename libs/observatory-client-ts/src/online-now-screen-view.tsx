import type { OnlineNowFilter } from '@libs/observatory-shared-ts/live-session';
import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import type { OnlineNowEntry } from '@libs/observatory-shared-ts/online-now-query';
import { AccountAutomationBadge } from '@libs/profile-client-ts/account-automation-badge';
import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Schema } from '@pkgs/ui-records-client-ts/register';
import {
  type Query,
  Register,
  retrieval,
  type Scope,
} from '@pkgs/ui-records-client-ts/register';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import { useLiveLabels } from './live-labels';
import { ObservatoryDenial } from './observatory-denial';

export type OnlineNowScreenViewProps = {
  /** Set when the person may not view the User Observatory; replaces the screen. */
  readonly denial?: DenialView | undefined;
  /** Which of those online now are shown. */
  readonly filter: OnlineNowFilter;
  /** The name typed into the search; narrows the rows as typed. */
  readonly search: string;
  /**
   * The latest list read; kept on screen while the next one loads and when
   * a later read fails, so what was known stays in view.
   */
  readonly entries: readonly OnlineNowEntry[] | undefined;
  /** A read is under way: the loading state without a list, else refreshing. */
  readonly loading: boolean;
  /** The last read failed; offers a retry, above the last list if there is one. */
  readonly failed: boolean;
  /** Rows open a live view of that app's screen. */
  readonly canWatch: boolean;
  readonly onFilterChange: (filter: OnlineNowFilter) => void;
  readonly onSearchChange: (search: string) => void;
  readonly onWatch: (sessionId: string) => void;
  readonly onRetry: () => void;
};

function matches(entry: OnlineNowEntry, search: string): boolean {
  return entry.username.toLowerCase().includes(search.trim().toLowerCase());
}

function rowKey(entry: OnlineNowEntry): string {
  return entry.username || entry.sessionId;
}

function NameCell(props: { entry: OnlineNowEntry }): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="heading">
      <DeviceAvatar
        avatarConfig={parseAvatarConfig(props.entry.avatarConfig)}
        seedFallback={props.entry.accountId}
        name={props.entry.username}
        purpose="observer"
      />
      <Narrative purpose="item">
        <Phrase purpose="name">{props.entry.username || t`Unnamed`}</Phrase>
      </Narrative>
    </Section>
  );
}

function KindCell(props: { entry: OnlineNowEntry }): JSX.Element {
  const { t } = useLingui();
  const labels = useLiveLabels();
  return (
    <Section purpose="tools">
      <Status
        subject="participant"
        label={labels.kind(props.entry.kind)}
        meaning="neutral"
      />
      <AccountAutomationBadge
        profileId={props.entry.accountId}
        isBot={props.entry.kind === 'synthetic'}
      />
      <Show when={props.entry.paused}>
        <Status subject="participant" label={t`Paused`} meaning="warning" />
      </Show>
    </Section>
  );
}

function useColumns(): Accessor<Schema<OnlineNowEntry>> {
  const { t, i18n } = useLingui();
  const labels = useLiveLabels();
  const time = (atMs: number) =>
    dateTimeFormat(i18n().locale, { timeStyle: 'short' }).format(
      new Date(atMs)
    );
  return createMemo<Schema<OnlineNowEntry>>(() => [
    {
      key: 'name',
      label: t`Name`,
      meaning: 'identity',
      sortValue: (entry) => entry.username,
      describe: (entry) => <NameCell entry={entry} />,
    },
    {
      key: 'kind',
      label: t`Kind`,
      meaning: 'description',
      sortValue: (entry) => labels.kind(entry.kind),
      describe: (entry) => <KindCell entry={entry} />,
    },
    {
      key: 'doing',
      label: t`Doing`,
      meaning: 'description',
      sortValue: (entry) => labels.activity(entry),
      describe: (entry) => labels.activity(entry),
    },
    {
      key: 'place',
      label: t`Place`,
      meaning: 'description',
      sortValue: (entry) => labels.place(entry.place),
      describe: (entry) => labels.place(entry.place),
    },
    {
      key: 'seen',
      label: t`Last seen`,
      meaning: 'time-of-day',
      sortValue: (entry) => entry.heartbeatAtMs,
      describe: (entry) => time(entry.heartbeatAtMs),
    },
  ]);
}

function useSearchField(props: OnlineNowScreenViewProps): Accessor<Query> {
  const { t } = useLingui();
  return createMemo<Query>(() => ({
    value: props.search,
    onChange: (value) => props.onSearchChange(value),
    label: t`Find someone online now`,
    placeholder: t`Name`,
    testId: 'online-now-search',
  }));
}

function useFilterField(
  props: OnlineNowScreenViewProps
): Accessor<Scope<OnlineNowFilter>> {
  const { t } = useLingui();
  return createMemo<Scope<OnlineNowFilter>>(() => ({
    label: t`Show who is online now`,
    options: [
      {
        key: 'everyone',
        label: t`Everyone`,
        testId: 'online-now-filter-everyone',
      },
      {
        key: 'people',
        label: t`People`,
        testId: 'online-now-filter-people',
      },
      {
        key: 'synthetic',
        label: t`Synthetic Users`,
        testId: 'online-now-filter-synthetic',
      },
    ],
    selected: props.filter,
    onSelect: (key) => props.onFilterChange(key),
    testId: 'online-now-filter',
  }));
}

function OnlineNowTable(props: {
  readonly administration: OnlineNowScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const columns = useColumns();
  const search = useSearchField(props.administration);
  const filter = useFilterField(props.administration);
  const rows = () =>
    props.administration.entries?.filter((entry) =>
      matches(entry, props.administration.search)
    );
  const count = () => {
    const shown = rows()?.length;
    return shown === undefined ? undefined : t`${shown} online now`;
  };
  return (
    <Register<OnlineNowEntry, OnlineNowFilter>
      label={t`Online now`}
      count={count()}
      schema={columns()}
      records={rows()}
      identify={rowKey}
      order={{ key: 'name', direction: 'ascending' }}
      inspect={
        props.administration.canWatch
          ? (entry) => props.administration.onWatch(entry.sessionId)
          : undefined
      }
      inspectLabel={(entry) => t`Watch ${entry.username} live`}
      search={search()}
      filter={filter()}
      read={retrieval({
        pending: props.administration.loading,
        label: t`Reading who is online now…`,
        failure: props.administration.failed
          ? {
              title: t`Online now could not be loaded.`,
              body: t`Check your connection and try again.`,
              onRetry: () => props.administration.onRetry(),
            }
          : undefined,
      })}
      empty={
        props.administration.search.trim() === ''
          ? {
              title: t`Nobody is online now`,
              body: t`People and Synthetic Users appear here as soon as they open the app.`,
            }
          : {
              title: t`Nobody online now has that name`,
              body: t`Check the name or clear the search.`,
            }
      }
      testId="online-now-row"
    />
  );
}

/**
 * `/admin/observatory/online`, presentational: whoever is online now,
 * people and Synthetic Users, as one table — each one's face and name,
 * whether a person or a Synthetic User (with its Bot tag, and paused when
 * it is), what they are doing, their place in the app and when they were
 * last seen. A search by name and a filter for everyone, people or
 * Synthetic Users head it; rows open a live view for those who may watch.
 * Its loading, refreshing, empty, failed (keeping the last list) and denied
 * states. `OnlineNowScreen` reads the list.
 */
export function OnlineNowScreenView(
  props: OnlineNowScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={
        <Page
          purpose="directory"
          route="online-now"
          trail={[
            { name: <Trans>Administration</Trans>, href: ADMINISTRATION_PATH },
            { name: <Trans>User Observatory</Trans>, href: OBSERVATORY_PATH },
            { name: <Trans>Online now</Trans> },
          ]}
        >
          <OnlineNowTable administration={props} />
        </Page>
      }
    >
      {(denial) => <ObservatoryDenial denial={denial()} />}
    </Show>
  );
}
