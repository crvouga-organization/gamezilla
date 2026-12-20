import type { OnlineNowFilter } from '@libs/observatory-shared-ts/live-session';
import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import type { OnlineNowEntry } from '@libs/observatory-shared-ts/online-now-query';
import { DeviceAvatar } from '@libs/profile-client-ts/device-avatar';
import { parseAvatarConfig } from '@libs/profile-shared-ts/avatar-config';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  type Detail,
  type NoResults,
  type Query,
  Register,
  retrieval,
  type Schema,
  type Scope,
} from '@pkgs/ui-records-client-ts/register';
import { EntryOperation } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import {
  Status,
  Supplement,
  useEventTime,
} from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import {
  tallyOnlineNow,
  useLiveLabels,
  useOnlineNowSummary,
} from './live-labels';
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
  /** When the list on screen was last read; says how fresh it is. */
  readonly asOfMs?: number | undefined;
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

function Face(props: { entry: OnlineNowEntry }): JSX.Element {
  return (
    <DeviceAvatar
      avatarConfig={parseAvatarConfig(props.entry.avatarConfig)}
      seedFallback={props.entry.accountId}
      name={props.entry.username}
      purpose="observer"
    />
  );
}

function Name(props: { entry: OnlineNowEntry }): JSX.Element {
  const { t } = useLingui();
  return (
    <Narrative purpose="item">
      <Phrase purpose="name">{props.entry.username || t`Unnamed`}</Phrase>
    </Narrative>
  );
}

function NameCell(props: { entry: OnlineNowEntry }): JSX.Element {
  return (
    <Section purpose="heading">
      <Face entry={props.entry} />
      <Name entry={props.entry} />
    </Section>
  );
}

function SyntheticBadges(props: { entry: OnlineNowEntry }): JSX.Element {
  const { t } = useLingui();
  const labels = useLiveLabels();
  return (
    <>
      <Show when={props.entry.kind === 'synthetic'}>
        <Status
          subject="participant"
          label={labels.kind('synthetic')}
          meaning="neutral"
        />
      </Show>
      <Show when={props.entry.paused}>
        <Status subject="participant" label={t`Paused`} meaning="warning" />
      </Show>
    </>
  );
}

function KindCell(props: { entry: OnlineNowEntry }): JSX.Element {
  const labels = useLiveLabels();
  return (
    <Section purpose="tools">
      <Show when={props.entry.kind === 'person'}>{labels.kind('person')}</Show>
      <SyntheticBadges entry={props.entry} />
    </Section>
  );
}

function WatchCell(): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="attribute">
      {t`Watch`}
      <EntryOperation operation="visit" />
    </Section>
  );
}

function OnlineNowBrief(props: { entry: OnlineNowEntry }): JSX.Element {
  const labels = useLiveLabels();
  return (
    <Section purpose="item">
      <Face entry={props.entry} />
      <Section purpose="details">
        <Section purpose="attributes">
          <Name entry={props.entry} />
          <SyntheticBadges entry={props.entry} />
        </Section>
        <Narrative purpose="description">
          {labels.activity(props.entry)} · {labels.place(props.entry.place)}
        </Narrative>
        <Show when={props.entry.kind === 'person'}>
          <Supplement purpose="description">{labels.kind('person')}</Supplement>
        </Show>
      </Section>
    </Section>
  );
}

function useWatchColumn(): Accessor<Detail<OnlineNowEntry>> {
  const { t } = useLingui();
  return createMemo<Detail<OnlineNowEntry>>(() => ({
    key: 'watch',
    label: t`Live view`,
    meaning: 'reference',
    describe: () => <WatchCell />,
  }));
}

function useOnlineNowColumns(
  canWatch: Accessor<boolean>
): Accessor<Schema<OnlineNowEntry>> {
  const { t } = useLingui();
  const labels = useLiveLabels();
  const watch = useWatchColumn();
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
      meaning: 'status',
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
    ...(canWatch() ? [watch()] : []),
  ]);
}

function useSearchField(props: OnlineNowScreenViewProps): Accessor<Query> {
  const { t } = useLingui();
  return createMemo<Query>(() => ({
    value: props.search,
    onChange: (value) => props.onSearchChange(value),
    label: t`Find someone online now`,
    placeholder: t`Search by name`,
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

function useCount(
  props: OnlineNowScreenViewProps,
  shown: Accessor<readonly OnlineNowEntry[] | undefined>
): Accessor<string | undefined> {
  const { t } = useLingui();
  const summary = useOnlineNowSummary();
  const updated = useEventTime(() => new Date(props.asOfMs ?? 0).toISOString());
  const freshness = () => {
    if (props.failed || props.asOfMs === undefined) return '';
    const when = updated();
    return ` · ${t`Updated ${when}`}`;
  };
  return () => {
    const all = props.entries;
    const matching = shown()?.length;
    if (all === undefined || matching === undefined) return undefined;
    const search = props.search.trim();
    if (search === '')
      return summary.sentence(tallyOnlineNow(all), props.filter) + freshness();
    const total = all.length;
    return t`${matching} of ${total} online now match “${search}”`;
  };
}

function useEmpty(props: OnlineNowScreenViewProps): Accessor<NoResults> {
  const { t } = useLingui();
  return () => {
    const search = props.search.trim();
    if (search !== '')
      return {
        title: t`Nobody online now matches “${search}”`,
        body: t`Check the name or clear the search.`,
      };
    if (props.filter === 'people')
      return {
        title: t`No people are online now`,
        body: t`Show everyone to see the Synthetic Users online now.`,
      };
    if (props.filter === 'synthetic')
      return {
        title: t`No Synthetic Users are online now`,
        body: t`Show everyone to see the people online now.`,
      };
    return {
      title: t`Nobody is online now`,
      body: t`People and Synthetic Users appear here as soon as they open the app.`,
    };
  };
}

function useFailure(props: OnlineNowScreenViewProps) {
  const { t, i18n } = useLingui();
  const lastRead = () => {
    if (props.entries === undefined || props.asOfMs === undefined)
      return undefined;
    return dateTimeFormat(i18n().locale, { timeStyle: 'medium' }).format(
      new Date(props.asOfMs)
    );
  };
  return () => {
    if (!props.failed) return undefined;
    const time = lastRead();
    if (props.entries === undefined)
      return {
        title: t`Online now could not be loaded.`,
        body: t`Check your connection and try again.`,
        onRetry: () => props.onRetry(),
      };
    return {
      title: t`Online now is not updating.`,
      body:
        time === undefined
          ? t`This list may be out of date. Check your connection and try again.`
          : t`This list is from ${time}. Check your connection and try again.`,
      onRetry: () => props.onRetry(),
    };
  };
}

function OnlineNowTable(props: {
  readonly administration: OnlineNowScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const columns = useOnlineNowColumns(() => props.administration.canWatch);
  const search = useSearchField(props.administration);
  const filter = useFilterField(props.administration);
  const rows = () =>
    props.administration.entries?.filter((entry) =>
      matches(entry, props.administration.search)
    );
  const count = useCount(props.administration, rows);
  const empty = useEmpty(props.administration);
  const failure = useFailure(props.administration);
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
      brief={(entry) => <OnlineNowBrief entry={entry} />}
      search={search()}
      filter={filter()}
      read={retrieval({
        pending: props.administration.loading,
        label: t`Reading who is online now…`,
        failure: failure(),
      })}
      empty={empty()}
      testId="online-now-row"
    />
  );
}

/**
 * `/admin/observatory/online`, presentational: whoever is online now,
 * people and Synthetic Users. A summary line answers first: how many,
 * how many of each kind, how many playing or looking for an opponent, and
 * how fresh the list is. Then one table: each one's face and name, whether
 * a person or a Synthetic User (and paused when it is), what they are doing
 * and their place in the app; a phone shows each as a two-line row. A
 * search by name and a filter for everyone, people or Synthetic Users head
 * it; rows open a live view for those who may watch. Its loading,
 * refreshing, empty (per filter and search), failed (keeping the last list
 * and saying when it was read) and denied states. `OnlineNowScreen` reads
 * the list.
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
