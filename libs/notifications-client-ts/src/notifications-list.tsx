import type {
  Notification,
  NotificationFilter,
  NotificationSection,
} from '@libs/notifications-shared-ts/notification';
import { NEEDS_YOU_SECTION_KEY } from '@libs/notifications-shared-ts/notifications-sections';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { ScreenBodyVirtualList } from '@pkgs/ui-root-client-ts/screen-body-virtual-list';
import { Heading } from '@pkgs/ui-root-client-ts/semantic-content';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';
import { Status } from '@pkgs/ui-root-client-ts/semantic-status';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { VirtualListPanelPlace } from '@pkgs/ui-root-client-ts/virtual-list';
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
      readonly place: VirtualListPanelPlace;
    }
  | { readonly kind: 'loading'; readonly key: 'loading' };

function itemPlace(index: number, count: number): VirtualListPanelPlace {
  if (count === 1) return 'only';
  if (index === 0) return 'first';
  return index === count - 1 ? 'last' : 'middle';
}

function rowPlace(row: ListRow): VirtualListPanelPlace {
  return row.kind === 'item' ? row.place : 'heading';
}

function pushItems(out: ListRow[], section: NotificationSection): void {
  section.items.forEach((interaction, index) => {
    out.push({
      kind: 'item',
      key: interaction.id,
      interaction,
      place: itemPlace(index, section.items.length),
    });
  });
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
    <StackHorizontal
      align="center"
      gap="sm"
      paddingTop={props.leading ? 'none' : 'xl'}
      paddingBottom="sm"
    >
      <Heading purpose="section">{props.title}</Heading>
      <Show when={props.count}>
        {(count) => (
          <StackVertical testId="notifications-group-count">
            <Status subject="count" label={String(count())} meaning="brand" />
          </StackVertical>
        )}
      </Show>
    </StackHorizontal>
  );
}

function DayHeading(props: {
  readonly title: JSX.Element;
  readonly leading: boolean;
  readonly nested: boolean;
}): JSX.Element {
  return (
    <StackVertical
      paddingTop={props.leading ? 'none' : 'lg'}
      paddingBottom="sm"
    >
      <Show
        when={props.nested}
        fallback={<Heading purpose="group">{props.title}</Heading>}
      >
        <Heading purpose="subgroup">{props.title}</Heading>
      </Show>
    </StackVertical>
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
  return (
    <StackVertical paddingX="lg">{renderCard(row.interaction)}</StackVertical>
  );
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
        <ScreenBodyVirtualList
          items={rows()}
          keyExtractor={(row) => row.key}
          estimateSize={72}
          renderItem={(row) => renderListRow(row, props.renderCard)}
          panelGroups={rowPlace}
        />
      }
    >
      <Match when={noItems() && props.isLoading}>
        <Loading scope="page" />
      </Match>
      <Match when={noItems()}>
        <StackVertical grow>
          <NotificationsEmptyState filter={props.filter} />
        </StackVertical>
      </Match>
    </Switch>
  );
}
