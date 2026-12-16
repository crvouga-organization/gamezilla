import { useScreenRefresh } from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { ScreenBase } from '@pkgs/ui-root-client-ts/screen-base';
import type { ScreenBaseBreadcrumb } from '@pkgs/ui-root-client-ts/screen-base-types';
import { useBreadcrumbNav } from '@pkgs/ui-root-client-ts/use-breadcrumb-nav';
import type { Href } from '@pkgs/ui-root-shared-ts/href';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { type PageAction, type ScreenRefreshHandler, usePageActions } from './page-actions';
import { lazyUiComponent } from './semantic-content';
import { pagePlan, type PagePurpose, type Tracking } from './structure-policy';

type PageProps = {
  route: string;
  trail: readonly ScreenBaseBreadcrumb[];
  actions?: readonly PageAction[] | undefined;
  /** Override pull-to-refresh, or pass `false` to opt out on a refreshable page. */
  onRefresh?: ScreenRefreshHandler | false | undefined;
  dataSet?: Tracking | undefined;
  children: JSX.Element;
} & (
  | { purpose: 'workbench' | 'missing'; decision?: never }
  | {
      purpose: Exclude<PagePurpose, 'workbench' | 'missing'>;
      decision?: JSX.Element;
    }
);

const ContentScreen = /* @__PURE__ */ lazyUiComponent(() =>
  import('@pkgs/ui-root-client-ts/content-screen').then((m) => m.ContentScreen)
);

const MenuScreen = /* @__PURE__ */ lazyUiComponent(() =>
  import('@pkgs/ui-root-client-ts/menu-screen').then((m) => m.MenuScreen)
);

/** A routed task. Its trail supplies the page title and ancestor destinations. */
export function Page(props: PageProps): JSX.Element {
  const actions = usePageActions(props);
  const screenRefresh = useScreenRefresh();
  const plan = () => pagePlan(props.purpose);
  const refresh = (): ScreenRefreshHandler | undefined => {
    if (props.onRefresh === false) return undefined;
    if (props.onRefresh !== undefined) return props.onRefresh;
    const action = props.actions?.find((entry) => entry.task === 'refresh');
    if (action !== undefined) return () => action.run();
    return plan().refreshable ? screenRefresh() : undefined;
  };
  return (
    <Show
      when={'independent' in plan()}
      fallback={
        <Show
          when={plan().groups}
          fallback={
            <ContentScreen
              screenId={props.route}
              breadcrumbs={props.trail}
              actions={actions()}
              dataSet={props.dataSet}
              width={plan().measure}
              titlePlacement={plan().title}
              footer={props.decision}
              onRefresh={refresh()}
            >
              {props.children}
            </ContentScreen>
          }
        >
          <MenuScreen
            screenId={props.route}
            breadcrumbs={props.trail}
            actions={actions()}
            dataSet={props.dataSet}
            footer={props.decision}
            onRefresh={refresh()}
          >
            {props.children}
          </MenuScreen>
        </Show>
      }
    >
      <ScreenBase
        screenId={props.route}
        breadcrumbs={props.trail}
        titlePlacement={plan().title}
        actions={actions()}
        dataSet={props.dataSet}
        content={() => props.children}
      />
    </Show>
  );
}

export function useReturn(fallback: Href) {
  return useBreadcrumbNav()(fallback);
}
