import { Button } from '@pkgs/ui-root-client-ts/button';
import { CollectionScreen } from '@pkgs/ui-root-client-ts/collection-screen';
import { CommandRegistryProvider } from '@pkgs/ui-root-client-ts/command-registry-context';
import { ContentScreen } from '@pkgs/ui-root-client-ts/content-screen';
import {
  HouseIcon,
  PlusIcon,
  RefreshCwIcon,
} from '@pkgs/ui-root-client-ts/icons';
import { KeyboardShortcutScope } from '@pkgs/ui-root-client-ts/keyboard-shortcut-scope';
import { MenuScreen } from '@pkgs/ui-root-client-ts/menu-screen';
import { usePendingNavigation } from '@pkgs/ui-root-client-ts/pending-navigation';
import {
  type ScreenRefreshHandler,
  ScreenRefreshProvider,
  useScreenRefresh,
} from '@pkgs/ui-root-client-ts/pull-to-refresh';
import { ScreenBase } from '@pkgs/ui-root-client-ts/screen-base';
import { useScreenBasePrimaryAction } from '@pkgs/ui-root-client-ts/screen-base-primary-action';
import type {
  ScreenBaseAction,
  ScreenBaseBreadcrumb,
  ScreenBasePrimaryAction,
} from '@pkgs/ui-root-client-ts/screen-base-types';
import { useScreenActive } from '@pkgs/ui-root-client-ts/screen-focus';
import { useBreadcrumbNav } from '@pkgs/ui-root-client-ts/use-breadcrumb-nav';
import { useCommandPalette } from '@pkgs/ui-root-client-ts/use-command-palette';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { Href } from '@pkgs/ui-root-shared-ts/href';
import type { JSX } from '@solidjs/web';
import {
  createContext,
  createMemo,
  Match,
  Show,
  Switch,
  useContext,
} from 'solid-js';
import { Section } from './semantic-section';
import type { Tracking } from './structure-policy';
import { directoryPlan, type PagePurpose, pagePlan } from './structure-policy';

export type { ScreenRefreshHandler, Tracking };
export type Ancestor = ScreenBaseBreadcrumb;

export type PageAction = {
  readonly task: keyof typeof tasks;
  readonly label: JSX.Element;
  readonly run: () => void;
  readonly pending?: boolean | undefined;
  readonly dataSet?: Tracking | undefined;
};

const tasks = {
  'sign-out': { type: 'secondary' },
  refresh: { type: 'secondary', icon: RefreshCwIcon },
  'find-friends': { type: 'default', overflow: 'never' },
  'mark-read': { type: 'default', overflow: 'never' },
  leave: { type: 'secondary', overflow: 'never' },
} as const satisfies Record<
  string,
  Pick<ScreenBaseAction, 'type' | 'icon' | 'overflow'>
>;

function usePageActions(props: {
  actions?: readonly PageAction[] | undefined;
}) {
  return createMemo(() =>
    props.actions?.map((action) => ({
      ...tasks[action.task],
      label: action.label,
      onClick: action.run,
      loading: action.pending,
      dataSet: action.dataSet,
    }))
  );
}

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

export type Creation = Pick<ScreenBasePrimaryAction, 'labels'> & {
  operation: () =>
    | Promise<undefined | 'declined' | (() => void)>
    | Promise<void>;
  dataSet?: Tracking;
  result: 'joined-space';
};

type DirectoryProps = Pick<
  PageProps,
  'route' | 'trail' | 'actions' | 'onRefresh' | 'children'
> & {
  creation?: Creation;
  pendingRequests?: JSX.Element;
  context?: JSX.Element;
  tools?: JSX.Element;
  actionsMayChange?: true;
};

function DirectoryBody(
  props: DirectoryProps & { bound?: ScreenBasePrimaryAction }
) {
  const mode = useLayoutMode();
  const actions = usePageActions(props);
  const screenRefresh = useScreenRefresh();
  const plan = () => directoryPlan(mode(), props.actionsMayChange === true);
  const refresh = (): ScreenRefreshHandler | undefined =>
    props.onRefresh === false
      ? undefined
      : (props.onRefresh ?? screenRefresh());
  return (
    <CollectionScreen
      screenId={props.route}
      breadcrumbs={props.trail}
      actions={actions()}
      onRefresh={refresh()}
      keepsActionRow={plan().reserveActions}
      primaryAction={plan().localCreation ? undefined : props.bound}
      aside={props.context}
      footer={
        plan().localCreation && props.bound ? (
          <Show when={props.bound.lifecycle}>
            {(lifecycle) => (
              <Button
                {...lifecycle().buttonProps}
                icon={PlusIcon}
                size="lg"
                fullWidth
                dataSet={props.bound?.dataSet}
              />
            )}
          </Show>
        ) : undefined
      }
      controls={
        <>
          {props.tools}
          <Show when={plan().inlineRequests}>{props.pendingRequests}</Show>
        </>
      }
    >
      {props.children}
    </CollectionScreen>
  );
}

/** Filterable records and their pending work. One creation lifecycle survives changes of layout. */
export function Directory(props: DirectoryProps): JSX.Element {
  return (
    <Show when={props.creation} fallback={<DirectoryBody {...props} />}>
      {(request) => {
        const active = useScreenActive();
        const navigation = usePendingNavigation();
        let visit: (() => void) | undefined;
        const config = (): ScreenBasePrimaryAction => ({
          labels: request().labels,
          operation: async () => {
            const result = await request().operation();
            if (result === 'declined') return result;
            visit = result ?? undefined;
            return undefined;
          },
          onSuccess: () => {
            const destination = visit;
            visit = undefined;
            if (active() && !navigation?.confirming()) destination?.();
          },
          icon: PlusIcon,
          successCue: 'space-joined',
          dataSet: request().dataSet,
        });
        const lifecycle = useScreenBasePrimaryAction(config);
        return <DirectoryBody {...props} bound={{ ...config(), lifecycle }} />;
      }}
    </Show>
  );
}

import { BadgedIcon } from '@pkgs/ui-root-client-ts/badged-icon';
import type {
  IconComponent,
  IconProps,
} from '@pkgs/ui-root-client-ts/create-icon';
import {
  GamesArt,
  NotificationsArt,
  ProfileArt,
  SearchArt,
} from '@pkgs/ui-root-client-ts/illustration-nav';
import { inboxCount } from './semantic-content';

export type Place =
  | 'home'
  | 'spaces'
  | 'profile'
  | 'search'
  | { readonly inbox: () => () => number };

const InboxUnreadContext = createContext<(() => number) | undefined>(undefined);

function badgedInboxIcon(Glyph: IconComponent): IconComponent {
  return (props: IconProps) => {
    const unread = useContext(InboxUnreadContext);
    return (
      <BadgedIcon
        intent="destructive"
        badge={unread === undefined ? undefined : inboxCount.badge(unread())}
      >
        <Glyph size={props.size} />
      </BadgedIcon>
    );
  };
}
const NotificationsBadgedArt = badgedInboxIcon(NotificationsArt);

const PLACE_ART: Record<Exclude<Place, object>, IconComponent> = {
  home: HouseIcon,
  spaces: GamesArt,
  profile: ProfileArt,
  search: SearchArt,
};
const navigationArt = (place: Place): IconComponent =>
  typeof place === 'object' ? NotificationsBadgedArt : PLACE_ART[place];

import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import {
  AppBar,
  ApplicationNavigation,
  useActivityLocation,
} from '@pkgs/ui-root-client-ts/app-bar';
import { AppFrame } from '@pkgs/ui-root-client-ts/app-frame';
import {
  AppFrameChromeProvider,
  useSetAppFrameHeader,
} from '@pkgs/ui-root-client-ts/app-frame-chrome';
import { AppLogo } from '@pkgs/ui-root-client-ts/app-logo';
import { BottomTabBar } from '@pkgs/ui-root-client-ts/bottom-tab-bar';

export function Application(
  props:
    | { readonly scope: 'administration'; readonly children: JSX.Element }
    | {
        readonly scope?: 'product';
        readonly navigation: JSX.Element;
        readonly status: JSX.Element;
        readonly account: JSX.Element;
        readonly notifications: JSX.Element;
        readonly children: JSX.Element;
      }
): JSX.Element {
  return (
    <Show
      when={props.scope !== 'administration' ? props : undefined}
      fallback={
        <AppFrameChromeProvider screenNavigation={false}>
          <AppFrame>{props.children}</AppFrame>
        </AppFrameChromeProvider>
      }
    >
      {(p) => (
        <ApplicationNavigation value="application">
          <AppFrameChromeProvider
            screenNavigation
            globalStatus={p().status}
            notifications={p().notifications}
            globalTrailing={
              <Section purpose="bar">
                {p().status}
                {p().account}
              </Section>
            }
          >
            <AppFrame header={p().navigation}>{props.children}</AppFrame>
          </AppFrameChromeProvider>
        </ApplicationNavigation>
      )}
    </Show>
  );
}

export function useActivityNavigation(): void {
  useSetAppFrameHeader(false);
}

type Route = {
  readonly name: string;
  readonly label: string;
  readonly destination: Place;
  readonly testID: string;
};
type NavigationProps<T extends Route> = {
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

function readInboxUnread(routes: readonly Route[]): number {
  for (const route of routes) {
    if (typeof route.destination === 'object')
      return inboxCount.at(route.destination);
  }
  return 0;
}

function navItem<T extends Route>(
  route: T,
  props: NavigationProps<T>,
  named: ReturnType<typeof inboxCount.useName>
) {
  const activate = () => props.open(route);
  const current = () => props.current(route);
  return {
    id: route.name,
    label: route.label,
    get accessibleLabel() {
      return named(route.label, inboxCount.at(route.destination));
    },
    icon: navigationArt(route.destination),
    get current() {
      return current();
    },
    get active() {
      return current();
    },
    onClick: activate,
    onPress: activate,
    dataSet:
      props.scope === 'workspace'
        ? { component: 'AppTabButton', testid: route.testID }
        : { testid: route.testID },
  };
}

export function Navigation<T extends Route>(
  props: NavigationProps<T>
): JSX.Element {
  const location = useActivityLocation();
  const { t } = useLingui();
  const named = inboxCount.useName();
  const items = createMemo(() =>
    props.routes.map((route) => navItem(route, props, named))
  );
  const unread = createMemo(() => readInboxUnread(props.routes));
  return (
    <InboxUnreadContext value={unread}>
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

import { Icon } from '@pkgs/ui-root-client-ts/icon';
import { IconButton } from '@pkgs/ui-root-client-ts/icon-button';
import { BellIcon } from '@pkgs/ui-root-client-ts/icons';
import { namedCommand } from './action-policy';

const NotificationsBellIcon = badgedInboxIcon(BellIcon);

function visitSymbol(place: Place): IconComponent {
  return typeof place === 'object'
    ? NotificationsBellIcon
    : navigationArt(place);
}

export function Visit(props: {
  destination: Place;
  label: string;
  run: () => void;
  testId: string;
}): JSX.Element {
  const mode = useLayoutMode();
  const named = inboxCount.useName();
  const symbol = createMemo(() => visitSymbol(props.destination));
  const inboxUnread = (): number => inboxCount.at(props.destination);
  const name = (): string => named(props.label, inboxUnread());
  return (
    <InboxUnreadContext value={inboxUnread}>
      <Show
        when={namedCommand('destination', mode())}
        fallback={
          <IconButton
            label={name()}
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
          aria-label={name()}
          onClick={props.run}
          icon={symbol()}
          dataSet={{ testid: props.testId }}
        />
      </Show>
    </InboxUnreadContext>
  );
}

import { AppRouterProvider } from '@pkgs/ui-root-client-ts/app-router';
import { OverlayPortalProvider } from '@pkgs/ui-root-client-ts/overlay-portal';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { ToastProvider } from '@pkgs/ui-root-client-ts/toaster';
export function Journey(props: {
  readonly history: 'document' | 'local';
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <AppRouterProvider documentHistory={props.history === 'document'}>
      {props.children}
    </AppRouterProvider>
  );
}

type InteractionHostProps = { readonly children: JSX.Element } & (
  | { readonly scope: 'application' | 'embedded' }
  | { readonly scope: 'recovery' }
  | { readonly scope: 'simulation' }
);

export function InteractionHost(props: InteractionHostProps): JSX.Element {
  return (
    <Show
      when={props.scope !== 'simulation'}
      fallback={
        <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
          <SurfaceStackProvider>
            <ToastProvider>{props.children}</ToastProvider>
          </SurfaceStackProvider>
        </ThemeProvider>
      }
    >
      <Show
        when={props.scope !== 'recovery'}
        fallback={<ToastProvider>{props.children}</ToastProvider>}
      >
        <OverlayPortalProvider containFixedPortals={props.scope === 'embedded'}>
          <SurfaceStackProvider>
            <ToastProvider>{props.children}</ToastProvider>
          </SurfaceStackProvider>
        </OverlayPortalProvider>
      </Show>
    </Show>
  );
}

type TaskOwner = { readonly children: JSX.Element } & (
  | { subject: 'embedded' | 'console'; active: boolean }
  | {
      subject: 'application';
      ownsInput: boolean;
      tasks: JSX.Element;
      onRefresh?: ScreenRefreshHandler | undefined;
    }
);

function ActiveTasks(props: { children: JSX.Element }) {
  const search = useCommandPalette();
  return <Show when={search.isOpen()}>{props.children}</Show>;
}

/** Only the active workspace handles task shortcuts. */
export function TaskScope(props: TaskOwner): JSX.Element {
  return (
    <Switch>
      <Match when={props.subject === 'embedded' ? props : undefined}>
        {(e) => (
          <KeyboardShortcutScope active={e().active}>
            {props.children}
          </KeyboardShortcutScope>
        )}
      </Match>
      <Match when={props.subject === 'console' ? props : undefined}>
        {(c) => (
          <CommandRegistryProvider enableDefaultShortcuts={c().active}>
            {props.children}
          </CommandRegistryProvider>
        )}
      </Match>
      <Match when={props.subject === 'application' ? props : undefined}>
        {(app) => {
          const inner = () => (
            <ScreenRefreshProvider value={app().onRefresh}>
              <CommandRegistryProvider enableDefaultShortcuts>
                <ActiveTasks>{app().tasks}</ActiveTasks>
                {props.children}
              </CommandRegistryProvider>
            </ScreenRefreshProvider>
          );
          return (
            <Show when={app().ownsInput} fallback={inner()}>
              <KeyboardShortcutScope active>{inner()}</KeyboardShortcutScope>
            </Show>
          );
        }}
      </Match>
    </Switch>
  );
}

export function useReturn(fallback: Href) {
  return useBreadcrumbNav()(fallback);
}
