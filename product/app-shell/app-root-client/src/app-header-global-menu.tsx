import { deferredModule } from '@platform/async-shared/deferred';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  AccountMenuTrigger,
  Portrait,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import {
  type GlobalMenuIdentity,
  useGlobalMenuIdentity,
} from '@product/app-env-client/global-menu-identity-context';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import type { JSX } from '@solidjs/web';
import { createSignal, onCleanup, Show } from 'solid-js';
import { useCanViewBilling } from './billing-access-context';
import { createConnectivity } from './use-connectivity';

type MenuViewComponent =
  typeof import('./app-header-global-menu-view').AppHeaderGlobalMenuView;

const GLOBAL_MENU_VIEW = deferredModule(
  () => import('./app-header-global-menu-view')
);

function collapsedAccountFace(
  identity: GlobalMenuIdentity,
  purpose: PortraitPurpose
): JSX.Element {
  const render = identity.avatar;
  if (render === null) return <Portrait subject="self" purpose={purpose} />;
  return render(purpose);
}

/** Wires `AppHeaderGlobalMenuView` to identity, connectivity and navigation. */
export function AppHeaderGlobalMenu(): JSX.Element {
  const { t } = useLingui();
  const router = useRouter();
  const connectivity = createConnectivity();
  const menuIdentity = useGlobalMenuIdentity();
  const canViewBilling = useCanViewBilling();
  const cachedView = GLOBAL_MENU_VIEW.peek()?.AppHeaderGlobalMenuView;
  const [loaded, setLoaded] = createSignal<{
    readonly component: MenuViewComponent;
  } | null>(cachedView === undefined ? null : { component: cachedView });
  const [wantOpen, setWantOpen] = createSignal(false);
  let disposed = false;
  onCleanup(() => {
    disposed = true;
  });
  const warm = (): void => {
    void GLOBAL_MENU_VIEW.load().catch(() => undefined);
  };
  const open = (): void => {
    setWantOpen(true);
    const cached = GLOBAL_MENU_VIEW.peek();
    if (cached !== undefined) {
      setLoaded({ component: cached.AppHeaderGlobalMenuView });
      return;
    }
    void GLOBAL_MENU_VIEW.load()
      .then((mod) => {
        if (!disposed) setLoaded({ component: mod.AppHeaderGlobalMenuView });
      })
      .catch(() => {
        if (!disposed) setWantOpen(false);
      });
  };
  return (
    <Show
      when={loaded()}
      keyed
      fallback={
        <AccountMenuTrigger
          label={t`Account menu`}
          testId={Handles.statusCurrentUser}
          onOpen={open}
          onPreload={warm}
        >
          {collapsedAccountFace(menuIdentity(), 'account')}
        </AccountMenuTrigger>
      }
    >
      {(entry) => (
        <entry.component
          identity={menuIdentity()}
          connectivity={connectivity.status()}
          onNavigate={(href) => router.push(href)}
          canViewBilling={canViewBilling()}
          defaultOpen={wantOpen()}
        />
      )}
    </Show>
  );
}
