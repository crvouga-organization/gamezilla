import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  type Option,
  Options,
} from '@platform/ui-semantic-client/semantic-collection';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type Notification,
  TURN_NOTICE,
} from '@product/notifications-shared/notification';
import type { NotificationCardActions } from '@product/notifications-shared/notification-action';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import type { PushSwitch } from './push-switch';
import { usePushSwitch } from './push-switch-context';

function canMuteTurn(device: PushSwitch | null, item: Notification): boolean {
  return (
    item.sourceType === TURN_NOTICE &&
    device !== null &&
    Boolean(device.on() || device.otherDevices?.() || item.pushMuted)
  );
}

/** Leave the card face for the answer or board. Archived turns can still be muted. */
export function InboxCardMenu(props: {
  readonly cardTestId: string | undefined;
  readonly target: string | undefined;
  readonly interaction: Notification;
  readonly actions: NotificationCardActions;
}): JSX.Element {
  const { t } = useLingui();
  const push = usePushSwitch();
  const options = createMemo(() => {
    const item = props.interaction;
    const actions: Option[] = [];
    const mute = props.actions.muteTurn;
    if (mute && canMuteTurn(push(), item)) {
      actions.push({
        task: item.pushMuted ? 'unmute' : 'mute',
        label: item.pushMuted
          ? t`Unmute turns for this game`
          : t`Mute turns for this game`,
        run: () => void mute(item.id, !item.pushMuted),
      });
    }
    if (!item.isArchived && props.cardTestId) {
      actions.push({
        task: 'archive',
        label: t`Archive`,
        run: () => void props.actions.archive(item.id),
        dataSet: { testid: Handles.notificationsArchive(props.cardTestId) },
      });
    }
    return actions;
  });
  return (
    <Show when={options().length > 0}>
      <Section purpose="unit">
        <Options
          scope="entry"
          name={props.target ? t`More for ${props.target}` : t`More`}
          actions={options()}
          dataSet={
            props.cardTestId
              ? { testid: Handles.notificationsCardMenu(props.cardTestId) }
              : undefined
          }
        />
      </Section>
    </Show>
  );
}
