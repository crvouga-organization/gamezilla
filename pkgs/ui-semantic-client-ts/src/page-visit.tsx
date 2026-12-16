import { BadgedIcon } from '@pkgs/ui-root-client-ts/badged-icon';
import { Button } from '@pkgs/ui-root-client-ts/button';
import type {
  IconComponent,
  IconProps,
} from '@pkgs/ui-root-client-ts/create-icon';
import { Icon } from '@pkgs/ui-root-client-ts/icon';
import { IconButton } from '@pkgs/ui-root-client-ts/icon-button';
import { BellIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import { NotificationsArt } from '@pkgs/ui-root-client-ts/illustration-nav';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, useContext } from 'solid-js';
import { namedCommand } from './action-policy';
import {
  InboxUnreadContext,
  navigationArt,
  type Place,
  unreadBadge,
} from './page-workspace-navigation';

function NotificationsBellIcon(props: IconProps): JSX.Element {
  const unread = useContext(InboxUnreadContext);
  return (
    <BadgedIcon
      badge={unread === undefined ? undefined : unreadBadge(unread())}
    >
      <BellIcon size={props.size} />
    </BadgedIcon>
  );
}

function visitSymbol(place: Place): IconComponent {
  if (typeof place === 'object') return NotificationsBellIcon;
  const fallback = navigationArt(place);
  return fallback === undefined ? NotificationsArt : fallback;
}

export function Visit(props: {
  destination: Place;
  label: string;
  run: () => void;
  testId: string;
}): JSX.Element {
  const mode = useLayoutMode();
  const symbol = createMemo(() => visitSymbol(props.destination));
  const inboxUnread = (): number =>
    typeof props.destination === 'object' ? props.destination.inbox()() : 0;
  return (
    <InboxUnreadContext value={inboxUnread}>
      <Show
        when={namedCommand('destination', mode())}
        fallback={
          <IconButton
            label={props.label}
            onClick={props.run}
            size="lg"
            tooltip="default"
            dataSet={{ testid: props.testId }}
          >
            <Icon icon={symbol()} size="lg" />
          </IconButton>
        }
      >
        <Button
          size="sm"
          intent="neutral"
          variant="ghost"
          title={props.label}
          onClick={props.run}
          icon={symbol()}
          dataSet={{ testid: props.testId }}
        />
      </Show>
    </InboxUnreadContext>
  );
}
