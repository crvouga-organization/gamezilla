import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type {
  Notification,
  NotificationFilter,
  NotificationSection,
} from '@product/notifications-shared/notification';
import { NEEDS_YOU_SECTION_KEY } from '@product/notifications-shared/notifications-sections';
import { Handles } from '@product/test-ids-shared/handles';
import { Entries } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, Show } from 'solid-js';
import { InboxCards, useInboxCards } from './inbox-card-display';
import type { InboxChoiceFailure } from './inbox-choice-failure';
import { InboxChoiceFailureNotice } from './inbox-choice-failure-notice';
import { InboxReaderHost } from './inbox-message-reader';
import { NotificationsEmptyState } from './notifications-empty-state';

export type MarkAllRead = {
  readonly pending: boolean;
  readonly failure: InboxChoiceFailure | null;
  readonly run: () => void;
};

type NotificationsListProps = {
  readonly sections: readonly NotificationSection[];
  readonly isLoading: boolean;
  readonly filter: NotificationFilter;
  /** One card per notification: drawn by the sub it came from, or the default. */
  readonly renderCard: (interaction: Notification) => JSX.Element;
  /**
   * Set while anything is unread: Mark all read sits at the end of the
   * list's first heading, beside the notifications it clears.
   */
  readonly markAllRead?: MarkAllRead | undefined;
  readonly onSettings?: (() => void) | undefined;
};

export type ListRow =
  | {
      readonly kind: 'group';
      readonly key: string;
      readonly title: JSX.Element;
      readonly count: number | null;
      readonly leading: boolean;
    }
  | {
      readonly kind: 'header';
      readonly key: string;
      readonly title: JSX.Element;
      readonly leading: boolean;
      readonly nested: boolean;
    }
  | {
      readonly kind: 'item';
      readonly key: string;
      readonly interaction: NotificationSection['items'][number];
    }
  | { readonly kind: 'loading'; readonly key: 'loading' }
  | {
      readonly kind: 'settings';
      readonly key: 'settings';
      readonly open: () => void;
    };

function pushItems(
  out: ListRow[],
  section: NotificationSection,
  items: WeakMap<Notification, ListRow>
): void {
  for (const interaction of section.items) {
    let row = items.get(interaction);
    if (!row) {
      row = { kind: 'item', key: interaction.id, interaction };
      items.set(interaction, row);
    }
    out.push(row);
  }
}

function sameHeading(old: ListRow, next: HeadingRow): boolean {
  if (old.kind !== next.kind || old.key !== next.key) return false;
  if (old.title !== next.title || old.leading !== next.leading) return false;
  return old.kind === 'header'
    ? next.kind === 'header' && old.nested === next.nested
    : next.kind === 'group' && old.count === next.count;
}

export function notificationRows(
  sections: readonly NotificationSection[],
  activityTitle: JSX.Element,
  options: {
    readonly previous?: readonly ListRow[] | undefined;
    readonly items?: WeakMap<Notification, ListRow>;
    readonly settings?: Extract<ListRow, { kind: 'settings' }> | undefined;
  } = {}
): ListRow[] {
  const {
    previous,
    items = new WeakMap<Notification, ListRow>(),
    settings,
  } = options;
  const out: ListRow[] = [];
  function heading(next: HeadingRow) {
    const old = previous?.[out.length];
    out.push(old && sameHeading(old, next) ? old : next);
  }
  const shown = sections.filter((section) => section.items.length > 0);
  const grouped = shown.some(
    (section) => section.key === NEEDS_YOU_SECTION_KEY
  );
  let activityOpen = false;
  for (const section of shown) {
    if (section.key === NEEDS_YOU_SECTION_KEY) {
      heading({
        kind: 'group',
        key: `g:${section.key}`,
        title: section.title,
        count: section.items.length,
        leading: out.length === 0,
      });
      pushItems(out, section, items);
      if (settings) out.push(settings);
      continue;
    }
    const opensActivity = grouped && !activityOpen;
    if (opensActivity) {
      activityOpen = true;
      heading({
        kind: 'group',
        key: 'g:activity',
        title: activityTitle,
        count: null,
        leading: out.length === 0,
      });
    }
    heading({
      kind: 'header',
      key: `h:${section.key}`,
      title: section.title,
      leading: out.length === 0 || opensActivity,
      nested: grouped,
    });
    pushItems(out, section, items);
  }
  return out;
}

type HeadingRow = Extract<ListRow, { kind: 'group' | 'header' }>;

function GroupWords(props: {
  readonly title: JSX.Element;
  readonly count: number | null;
}): JSX.Element {
  return (
    <>
      <Heading purpose="section">{props.title}</Heading>
      <Show when={props.count}>
        {(count) => (
          <Section purpose="unit" testId="notifications-group-count">
            <Status subject="count" label={String(count())} meaning="unread" />
          </Section>
        )}
      </Show>
    </>
  );
}

function DayWords(props: {
  readonly title: JSX.Element;
  readonly nested: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.nested}
      fallback={<Heading purpose="section">{props.title}</Heading>}
    >
      <Heading purpose="subgroup">{props.title}</Heading>
    </Show>
  );
}

function HeadingWords(props: { readonly row: HeadingRow }): JSX.Element {
  return (
    <Show
      when={props.row.kind === 'group' ? props.row : undefined}
      keyed
      fallback={
        <Show when={props.row.kind === 'header' ? props.row : undefined} keyed>
          {(day) => <DayWords title={day.title} nested={day.nested} />}
        </Show>
      }
    >
      {(group) => <GroupWords title={group.title} count={group.count} />}
    </Show>
  );
}

function ListHeading(props: { readonly row: HeadingRow }): JSX.Element {
  return (
    <Show
      when={props.row.kind === 'group'}
      fallback={
        <Section purpose="groupTitle" first={props.row.leading}>
          <HeadingWords row={props.row} />
        </Section>
      }
    >
      <Section purpose="stepTitle" first={props.row.leading}>
        <HeadingWords row={props.row} />
      </Section>
    </Show>
  );
}

function InboxHeading(props: {
  readonly row: HeadingRow;
  readonly markAllRead: MarkAllRead;
}): JSX.Element {
  const { t } = useLingui();
  const noticeId = createUniqueId();
  const choice = () => t`Mark all read`;
  const problem = () => props.markAllRead.failure;
  return (
    <Section purpose="description">
      <Section purpose="collectionTitle">
        <Section purpose="heading">
          <HeadingWords row={props.row} />
        </Section>
        <Show when={problem() !== 'refused'}>
          <Action
            scope="item"
            purpose="support"
            label={problem() ? t`Retry` : choice()}
            name={problem() ? t`Retry ${choice()}` : undefined}
            describedBy={problem() ? noticeId : undefined}
            pending={props.markAllRead.pending}
            run={() => props.markAllRead.run()}
            dataSet={{ testid: Handles.notificationsMarkAllRead }}
          />
        </Show>
      </Section>
      <Show when={problem()}>
        {(failure) => (
          <InboxChoiceFailureNotice
            id={noticeId}
            failure={failure()}
            choice={choice()}
          />
        )}
      </Show>
    </Section>
  );
}

function renderListRow(
  row: ListRow,
  list: Pick<NotificationsListProps, 'renderCard' | 'markAllRead'>,
  first: boolean
): JSX.Element {
  if (row.kind === 'loading') {
    return <Loading scope="item" />;
  }
  if (row.kind === 'settings') {
    return (
      <Action
        scope="item"
        purpose="support"
        label={<Trans>Notification settings</Trans>}
        opens="dialog"
        run={row.open}
      />
    );
  }
  if (row.kind === 'item') {
    return (
      <Section
        purpose="contained"
        dataSet={{ kind: 'inbox-item', sourceid: row.key }}
      >
        {list.renderCard(row.interaction)}
      </Section>
    );
  }
  return (
    <Show
      when={first ? list.markAllRead : undefined}
      fallback={<ListHeading row={row} />}
    >
      {(markAllRead) => <InboxHeading row={row} markAllRead={markAllRead()} />}
    </Show>
  );
}

/** The inbox's day sections, a trailing loader while more load, or its empty state. */
export function NotificationsList(props: NotificationsListProps): JSX.Element {
  const cards = useInboxCards(() => props.sections);
  const noItems = createMemo(() =>
    props.sections.every((section) => section.items.length === 0)
  );

  const items = new WeakMap<Notification, ListRow>();
  const settings = createMemo(() =>
    props.onSettings
      ? ({ kind: 'settings', key: 'settings', open: props.onSettings } as const)
      : undefined
  );
  const rows = createMemo<ListRow[]>((previous) => {
    const out = notificationRows(props.sections, <Trans>Activity</Trans>, {
      previous,
      items,
      settings: settings(),
    });
    if (props.isLoading) {
      out.push({ kind: 'loading', key: 'loading' });
    }
    return out;
  });

  const first = createMemo(() => rows()[0]);
  return (
    <InboxCards value={cards}>
      <InboxReaderHost items={cards().items}>
        <Show
          when={!noItems()}
          fallback={
            <Section purpose="directoryPanel">
              <NotificationsEmptyState
                filter={props.filter}
                loading={props.isLoading}
              />
            </Section>
          }
        >
          <Entries
            purpose="inbox"
            items={rows()}
            identify={(row) => row.key}
            describe={(row) =>
              renderListRow(row, props, row.kind !== 'item' && row === first())
            }
            isRecord={(row) => row.kind === 'item'}
          />
        </Show>
      </InboxReaderHost>
    </InboxCards>
  );
}
