import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { useEventTime } from '@platform/ui-semantic-client/semantic-status';
import {
  ADMINISTRATION_PATH,
  OBSERVATORY_PATH,
} from '@product/observatory-shared/observatory-routes';
import type { OnlineNowEntry } from '@product/observatory-shared/online-now-query';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import { parseAvatarConfig } from '@product/profile-shared/avatar-config';
import {
  type NoResults,
  type Query,
  Register,
  retrieval,
  type Schema,
} from '@product/ui-records-client/register';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
import {
  countOnlinePeople,
  tallyOnlineNow,
  useLiveLabels,
  useOnlineNowSummary,
  useWatchLabel,
} from './live-labels';
import { ObservatoryDenial } from './observatory-denial';

export type OnlineNowScreenViewProps = {
  /** Set when the person may not view the User Observatory; replaces the screen. */
  readonly denial?: DenialView | undefined;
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
  /** Rows open the session's public activity and place in the app. */
  readonly canWatch: boolean;
  readonly onSearchChange: (search: string) => void;
  readonly onWatch: (sessionId: string) => void;
  readonly onRetry: () => Promise<unknown>;
};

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
  const labels = useLiveLabels();
  return (
    <Narrative purpose="item">
      <Phrase purpose="name">{labels.name(props.entry)}</Phrase>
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

function OnlineNowBrief(props: { entry: OnlineNowEntry }): JSX.Element {
  const labels = useLiveLabels();
  return (
    <Section purpose="item">
      <Face entry={props.entry} />
      <Section purpose="details">
        <Section purpose="attributes">
          <Name entry={props.entry} />
        </Section>
        <Narrative purpose="description">
          {labels.activity(props.entry)} · {labels.place(props.entry.place)}
        </Narrative>
      </Section>
    </Section>
  );
}

function useOnlineNowColumns(): Accessor<Schema<OnlineNowEntry>> {
  const { t } = useLingui();
  const labels = useLiveLabels();
  return createMemo<Schema<OnlineNowEntry>>(() => [
    {
      key: 'name',
      label: t`Name`,
      meaning: 'identity',
      sortValue: labels.name,
      describe: (entry) => <NameCell entry={entry} />,
    },
    {
      key: 'doing',
      label: t`Activity`,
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
    const matches = shown();
    if (all === undefined || matches === undefined) return undefined;
    const search = props.search.trim();
    if (search === '')
      return summary.sentence(tallyOnlineNow(all)) + freshness();
    const total = countOnlinePeople(all);
    const matching = countOnlinePeople(matches);
    if (matching === 1) return t`1 of ${total} online now matches “${search}”`;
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
    return {
      title: t`Nobody is online now`,
      body: t`People appear here as soon as they open the app.`,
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
  return () =>
    props.failed
      ? {
          title: t`Couldn't load the online list`,
          asOf: lastRead(),
          onRetry: () => props.onRetry(),
        }
      : undefined;
}

function OnlineNowTable(props: {
  readonly administration: OnlineNowScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  const labels = useLiveLabels();
  const columns = useOnlineNowColumns();
  const search = useSearchField(props.administration);
  const rows = createMemo(() => {
    const query = props.administration.search.trim().toLowerCase();
    const entries = props.administration.entries;
    return query === ''
      ? entries
      : entries?.filter((entry) =>
          labels.name(entry).toLowerCase().includes(query)
        );
  });
  const count = useCount(props.administration, rows);
  const watchLabel = useWatchLabel(rows);
  const empty = useEmpty(props.administration);
  const failure = useFailure(props.administration);
  return (
    <Register<OnlineNowEntry>
      label={t`Online now`}
      count={count()}
      schema={columns()}
      records={rows()}
      identify={(entry) => entry.sessionId}
      order={{ key: 'name', direction: 'ascending' }}
      inspect={
        props.administration.canWatch
          ? (entry) => props.administration.onWatch(entry.sessionId)
          : undefined
      }
      inspectLabel={watchLabel}
      brief={(entry) => <OnlineNowBrief entry={entry} />}
      search={search()}
      read={retrieval({
        pending: props.administration.loading,
        label: t`Loading online activity…`,
        failure: failure(),
      })}
      empty={empty()}
      testId="online-now-row"
    />
  );
}

/** Lists online sessions with their public activity and place. */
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
