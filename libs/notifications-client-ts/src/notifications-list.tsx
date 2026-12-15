import type {
  Notification,
  NotificationFilter,
  NotificationSection,
} from '@libs/notifications-shared-ts/notification';
import { NEEDS_YOU_SECTION_KEY } from '@libs/notifications-shared-ts/notifications-sections';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Entries } from '@pkgs/ui-records-client-ts/listing';
import { Heading } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import { NotificationsEmptyState } from './notifications-empty-state';

type NotificationsListProps = {
  readonly sections: readonly NotificationSection[];
  readonly isLoading: boolean;
  readonly filter: NotificationFilter;
  /** One card per notification: drawn by the sub it came from, or the default. */
  readonly renderCard: (interaction: Notification) => JSX.Element;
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
  | { readonly kind: 'loading'; readonly key: 'loading' };

function pushItems(out: ListRow[], section: NotificationSection): void {
  for (const interaction of section.items) {
    out.push({
      kind: 'item',
      key: interaction.id,
      interaction,
    });
  }
}

export function notificationRows(
  sections: readonly NotificationSection[],
  activityTitle: JSX.Element
): ListRow[] {
  const out: ListRow[] = [];
  const shown = sections.filter((section) => section.items.length > 0);
  const grouped = shown.some(
    (section) => section.key === NEEDS_YOU_SECTION_KEY
  );
  let activityOpen = false;
  for (const section of shown) {
    if (section.key === NEEDS_YOU_SECTION_KEY) {
      out.push({
        kind: 'group',
        key: `g:${section.key}`,
        title: section.title,
        count: section.items.length,
        leading: out.length === 0,
      });
      pushItems(out, section);
      continue;
    }
    const opensActivity = grouped && !activityOpen;
    if (opensActivity) {
      activityOpen = true;
      out.push({
        kind: 'group',
        key: 'g:activity',
        title: activityTitle,
        count: null,
        leading: out.length === 0,
      });
    }
    out.push({
      kind: 'header',
      key: `h:${section.key}`,
      title: section.title,
      leading: out.length === 0 || opensActivity,
      nested: grouped,
    });
    pushItems(out, section);
  }
  return out;
}

function GroupHeading(props: {
  readonly title: JSX.Element;
  readonly count: number | null;
  readonly leading: boolean;
}): JSX.Element {
  return (
    <Section purpose="stepTitle" first={props.leading}>
      <Heading purpose="section">{props.title}</Heading>
      <Show when={props.count}>
        {(count) => (
          <Section purpose="unit" testId="notifications-group-count">
            <Status subject="count" label={String(count())} meaning="unread" />
          </Section>
        )}
      </Show>
    </Section>
  );
}

function DayHeading(props: {
  readonly title: JSX.Element;
  readonly leading: boolean;
  readonly nested: boolean;
}): JSX.Element {
  return (
    <Section purpose="groupTitle" first={props.leading}>
      <Show
        when={props.nested}
        fallback={<Heading purpose="section">{props.title}</Heading>}
      >
        <Heading purpose="subgroup">{props.title}</Heading>
      </Show>
    </Section>
  );
}

function renderListRow(
  row: ListRow,
  renderCard: NotificationsListProps['renderCard']
): JSX.Element {
  if (row.kind === 'group') {
    return (
      <GroupHeading title={row.title} count={row.count} leading={row.leading} />
    );
  }
  if (row.kind === 'header') {
    return (
      <DayHeading title={row.title} leading={row.leading} nested={row.nested} />
    );
  }
  if (row.kind === 'loading') {
    return <Loading scope="item" />;
  }
  return <Section purpose="contained">{renderCard(row.interaction)}</Section>;
}

/** The inbox's day sections, a trailing loader while more load, or its empty state. */
export function NotificationsList(props: NotificationsListProps): JSX.Element {
  const noItems = createMemo(() =>
    props.sections.every((section) => section.items.length === 0)
  );

  const rows = createMemo((): ListRow[] => {
    const out = notificationRows(props.sections, <Trans>Activity</Trans>);
    if (props.isLoading) {
      out.push({ kind: 'loading', key: 'loading' });
    }
    return out;
  });

  return (
    <Switch
      fallback={
        <Entries
          purpose="inbox"
          items={rows()}
          identify={(row) => row.key}
          describe={(row) => renderListRow(row, props.renderCard)}
          isRecord={(row) => row.kind === 'item'}
        />
      }
    >
      <Match when={noItems() && props.isLoading}>
        <Loading scope="page" />
      </Match>
      <Match when={noItems()}>
        <Section purpose="directoryPanel">
          <NotificationsEmptyState filter={props.filter} />
        </Section>
      </Match>
    </Switch>
  );
}
