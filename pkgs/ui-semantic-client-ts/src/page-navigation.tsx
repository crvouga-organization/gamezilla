import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useActivityLocation } from '@pkgs/ui-root-client-ts/activity-location';
import { AppBar } from '@pkgs/ui-root-client-ts/app-bar';
import { AppLogo } from '@pkgs/ui-root-client-ts/app-logo';
import { BottomTabBar } from '@pkgs/ui-root-client-ts/bottom-tab-bar';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import {
  InboxUnreadContext,
  type NavigationRoute,
  readInboxUnread,
  useNavigationItems,
} from './page-workspace-navigation';

type NavigationProps<T extends NavigationRoute> = {
  readonly routes: readonly T[];
  readonly current: (route: T) => boolean;
  readonly open: (route: T) => void;
  readonly ongoing?: JSX.Element;
} & (
  | {
      scope: 'application';
      product: string;
      mark: string;
      account?: JSX.Element;
    }
  | { scope: 'workspace' }
);

export function Navigation<T extends NavigationRoute>(
  props: NavigationProps<T>
): JSX.Element {
  const location = useActivityLocation();
  const { t } = useLingui();
  const items = useNavigationItems({
    get scope() {
      return props.scope;
    },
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
      <Show
        when={props.scope === 'application' && props}
        fallback={
          <Show when={location() === 'dock'} fallback={props.ongoing}>
            <BottomTabBar
              aria-label={t`Navigation`}
              items={items()}
              dock={props.ongoing}
              dataSet={{ component: 'AppTabBar' }}
            />
          </Show>
        }
      >
        {(site) => (
          <AppBar
            leading={
              <AppLogo name={site().product} markSrc={site().mark} size="lg" />
            }
            items={items()}
            trailing={site().account}
            live={site().ongoing}
          />
        )}
      </Show>
    </InboxUnreadContext>
  );
}
