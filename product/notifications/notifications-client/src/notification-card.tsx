import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { Notification } from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { notificationCardTestId } from '@product/notifications-shared/notification-id';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Switch } from 'solid-js';
import { NotificationCardDefault } from './notification-card-default';
import { useNotificationRenderProvider } from './notifications-provider-registry';

export type NotificationCardProps = {
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
};

function sourceTestId(item: Notification): string {
  return notificationCardTestId({
    namespace: item.sourceNamespace,
    type: item.sourceType,
    id: item.sourceId,
  });
}

export function NotificationCard(props: NotificationCardProps): JSX.Element {
  const sync = useSyncEngine();
  const provider = useNotificationRenderProvider(
    () => props.interaction.sourceNamespace
  );

  const onCardPress = (): void => {
    props.actions.markRead(props.interaction.id).catch(() => undefined);
    provider()?.onCardPress?.(props.interaction, props.actions);
  };

  const customCard = createMemo<JSX.Element | null>(() => {
    const rendered = provider()?.renderCard?.(props.interaction, props.actions);
    return rendered === undefined || rendered === null ? null : rendered;
  });

  return (
    <Switch>
      <Match when={customCard()} keyed>
        {(card) => card}
      </Match>
      <Match when={provider()?.onCardPress !== undefined}>
        <NotificationCardDefault
          turnClock={sync.status()}
          interaction={props.interaction}
          actions={props.actions}
          showInlineActions={false}
          testID={sourceTestId(props.interaction)}
          onPress={onCardPress}
        />
      </Match>
      <Match when={true}>
        <NotificationCardDefault
          turnClock={sync.status()}
          interaction={props.interaction}
          actions={props.actions}
          testID={sourceTestId(props.interaction)}
          actionTestID={(action) =>
            `${sourceTestId(props.interaction)}-${action.id}`
          }
        />
      </Match>
    </Switch>
  );
}
