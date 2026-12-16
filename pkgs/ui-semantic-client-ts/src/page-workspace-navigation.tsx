import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useActivityLocation } from '@pkgs/ui-root-client-ts/activity-location';
import { BadgedIcon } from '@pkgs/ui-root-client-ts/badged-icon';
import { BottomTabBar } from '@pkgs/ui-root-client-ts/bottom-tab-bar';
import type {
  IconComponent,
  IconProps,
} from '@pkgs/ui-root-client-ts/create-icon';
import { HouseIcon } from '@pkgs/ui-root-client-ts/icons-opening';
import {
  GamesArt,
  NotificationsArt,
  ProfileArt,
  SearchArt,
} from '@pkgs/ui-root-client-ts/illustration-nav';
import type { JSX } from '@solidjs/web';
import { createContext, createMemo, Show, useContext } from 'solid-js';

export type Place =
  | 'home'
  | 'spaces'
  | 'profile'
  | 'search'
  | { readonly inbox: () => () => number };

export function unreadBadge(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count > 99 ? '99+' : String(count);
}

export const InboxUnreadContext = /* @__PURE__ */ createContext<
  (() => number) | undefined
>(undefined);

function NotificationsBadgedArt(props: IconProps): JSX.Element {
  const unread = useContext(InboxUnreadContext);
  return (
    <BadgedIcon
      badge={unread === undefined ? undefined : unreadBadge(unread())}
    >
      <NotificationsArt size={props.size} />
    </BadgedIcon>
  );
}

export function navigationArt(place: Place): IconComponent {
  switch (place) {
    case 'home':
      return HouseIcon;
    case 'spaces':
      return GamesArt;
    case 'profile':
      return ProfileArt;
    case 'search':
      return SearchArt;
    default:
      return NotificationsBadgedArt;
  }
}

export type NavigationRoute = {
  readonly name: string;
  readonly label: string;
  readonly destination: Place;
  readonly testID: string;
};

export function readInboxUnread(routes: readonly NavigationRoute[]): number {
  for (const route of routes) {
    if (typeof route.destination === 'object') {
      return route.destination.inbox()();
    }
  }
  return 0;
}

export function useNavigationItems<T extends NavigationRoute>(props: {
  readonly scope: 'application' | 'workspace';
  readonly routes: readonly T[];
  readonly current: (route: T) => boolean;
  readonly open: (route: T) => void;
}) {
  return createMemo(() =>
    props.routes.map((route) => {
      const activate = () => props.open(route);
      return {
        id: route.name,
        label: route.label,
        icon: navigationArt(route.destination),
        get current() {
          return props.current(route);
        },
        get active() {
          return props.current(route);
        },
        onClick: activate,
        onPress: activate,
        dataSet:
          props.scope === 'workspace'
            ? { component: 'AppTabButton', testid: route.testID }
            : { testid: route.testID },
      };
    })
  );
}

export function WorkspaceNavigation<T extends NavigationRoute>(props: {
  readonly routes: readonly T[];
  readonly current: (route: T) => boolean;
  readonly open: (route: T) => void;
  readonly ongoing?: JSX.Element;
}): JSX.Element {
  const location = useActivityLocation();
  const { t } = useLingui();
  const items = useNavigationItems({
    scope: 'workspace',
    get routes() {
      return props.routes;
    },
    get current() {
      return props.current;
    },
    get open() {
      return props.open;
    },
  });
  return (
    <InboxUnreadContext value={() => readInboxUnread(props.routes)}>
      <Show when={location() === 'dock'} fallback={props.ongoing}>
        <BottomTabBar
          aria-label={t`Navigation`}
          items={items()}
          dock={props.ongoing}
          dataSet={{ component: 'AppTabBar' }}
        />
      </Show>
    </InboxUnreadContext>
  );
}
