import { useLingui } from '@platform/lingui-solid-client/macro';
import { useModeration } from '@product/moderation-client/moderation-context';
import type {
  Notification,
  NotificationSection,
} from '@product/notifications-shared/notification';
import { displayNotification } from '@product/notifications-shared/notification-display';
import { type Accessor, createContext, createMemo, useContext } from 'solid-js';
import { useReminderHeading } from './turn-reminder';

type InboxCardDisplay = {
  readonly shown: Notification;
  readonly target: string;
};

export const InboxCards = createContext<ReturnType<
  typeof useInboxCards
> | null>(null);

export function useInboxCards(
  sections: Accessor<readonly NotificationSection[]>
) {
  const { t } = useLingui();
  const moderation = useModeration();
  const heading = useReminderHeading();
  const display = createMemo(() => {
    const rules = moderation();
    const cache = new WeakMap<Notification, Notification>();
    return (item: Notification) => {
      const existing = cache.get(item);
      if (existing) return existing;
      const shown = displayNotification(rules, item);
      cache.set(item, shown);
      return shown;
    };
  });
  return createMemo(() => {
    const cards = new Map<string, InboxCardDisplay>();
    const items = sections().flatMap((section) => section.items);
    const answers = Map.groupBy(
      items.flatMap((item) => item.actions),
      (action) => action.label
    );
    if (items.length < 2) return { cards, answers, items };
    const displayItem = display();
    const displayed = items.map((item) => heading(displayItem(item)));
    const groups = Map.groupBy(
      displayed,
      (shown) => shown.title.trim().replace(/\s+/g, ' ') || t`Notification`
    );
    for (const [title, group] of groups) {
      group.forEach((shown, index) => {
        const target =
          group.length === 1
            ? title
            : t`${title} (${index + 1} of ${group.length})`;
        cards.set(shown.id, { shown, target });
      });
    }
    return { cards, answers, items };
  });
}

export function useInboxCard(item: Accessor<Notification>) {
  const cards = useContext(InboxCards);
  const moderation = useModeration();
  const heading = useReminderHeading();
  const card = () => cards?.().cards.get(item().id);
  const shown = createMemo(
    () => card()?.shown ?? heading(displayNotification(moderation(), item()))
  );
  return { shown, target: () => card()?.target };
}
