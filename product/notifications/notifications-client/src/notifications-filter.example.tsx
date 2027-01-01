import type {
  NotificationFilter,
  NotificationSection,
} from '@product/notifications-shared/notification';
import { createSignal } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import {
  NotificationsScreenView,
  type NotificationsScreenViewProps,
} from './notifications-screen-view';

export function FilteredInbox(props: {
  readonly inbox: NotificationsScreenViewProps;
  readonly turns: readonly NotificationSection[];
  readonly actions: readonly NotificationSection[];
}) {
  const [filter, setFilter] = createSignal<NotificationFilter>(
    () => props.inbox.filter
  );
  const sections = () =>
    ({
      all: props.inbox.sections,
      turns: props.turns,
      action_required: props.actions,
      archived: [],
    })[filter()];
  return (
    <NotificationsScreenView
      isLoading={props.inbox.isLoading}
      failure={props.inbox.failure}
      markingAllRead={props.inbox.markingAllRead}
      renderCard={props.inbox.renderCard}
      onMarkAllRead={props.inbox.onMarkAllRead}
      pushOffer={props.inbox.pushOffer}
      denial={props.inbox.denial}
      filter={filter()}
      sections={sections()}
      onFilterChange={(next) => {
        setFilter(next);
        props.inbox.onFilterChange(next);
      }}
    />
  );
}

async function expectFilter(canvasElement: HTMLElement, name: string) {
  const canvas = within(canvasElement);
  const tab = await canvas.findByRole('tab', { name, selected: true });
  await canvasElement.ownerDocument.fonts.ready;
  const bounds = canvas
    .getByRole('tablist', { name: 'Filter notifications' })
    .getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  await expect(rect.width).toBeGreaterThanOrEqual(44);
  await expect(rect.height).toBeGreaterThanOrEqual(44);
  await expect(rect.left).toBeGreaterThanOrEqual(bounds.left - 0.5);
  await expect(rect.right).toBeLessThanOrEqual(bounds.right + 0.5);
  return tab;
}

type FilterCanvas = { readonly canvasElement: HTMLElement };

export async function checkFilterChange({
  args,
  canvasElement,
}: {
  readonly args: Pick<NotificationsScreenViewProps, 'onFilterChange'>;
  readonly canvasElement: HTMLElement;
}) {
  const canvas = within(canvasElement);
  await expectFilter(canvasElement, 'All');
  await userEvent.click(canvas.getByRole('tab', { name: 'Action needed' }));
  await expect(args.onFilterChange).toHaveBeenCalledWith('action_required');
  await expect(
    await expectFilter(canvasElement, 'Action needed')
  ).toHaveFocus();
  await userEvent.keyboard('{End}');
  await expect(await expectFilter(canvasElement, 'Archived')).toHaveFocus();
  await expect(await canvas.findByText('Nothing archived')).toBeVisible();
  await userEvent.keyboard('{Home}');
  await expect(await expectFilter(canvasElement, 'All')).toHaveFocus();
  await expect(
    await canvas.findByRole('button', { name: 'Mark all read' })
  ).toBeVisible();
}

export async function checkYourTurn({ canvasElement }: FilterCanvas) {
  const canvas = within(canvasElement);
  await expectFilter(canvasElement, 'Your turn');
  await expect(
    canvas.getAllByRole('button', { name: /^Open board/ })
  ).toHaveLength(2);
  await expect(canvas.queryByText(/Mute turns/)).toBeNull();
  await expect(canvas.queryByText('Accept')).toBeNull();
}

export async function checkActionNeeded({ canvasElement }: FilterCanvas) {
  const canvas = within(canvasElement);
  await expectFilter(canvasElement, 'Action needed');
  await expect(
    await canvas.findByRole('heading', { name: /Needs you/ })
  ).toBeVisible();
  await expect(
    canvas.queryByRole('button', { name: 'Mark all read' })
  ).toBeNull();
  await expect(
    canvas.queryByRole('button', { name: 'Notification settings' })
  ).toBeNull();
}

export async function checkArchived({ canvasElement }: FilterCanvas) {
  await expectFilter(canvasElement, 'Archived');
}
