import { Button } from '@pkgs/ui-root-client-ts/button';
import { CollectionScreen } from '@pkgs/ui-root-client-ts/collection-screen';
import { ContentScreen } from '@pkgs/ui-root-client-ts/content-screen';
import {
  HouseIcon,
  PlusIcon,
  RefreshCwIcon,
} from '@pkgs/ui-root-client-ts/icons';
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
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import type { Href } from '@pkgs/ui-root-shared-ts/href';
import type { JSX } from '@solidjs/web';
import {
  children,
  createContext,
  createMemo,
  Show,
  useContext,
} from 'solid-js';
import { Section } from './semantic-section';
import type { Tracking } from './structure-policy';
import { directoryPlan, type PagePurpose, pagePlan } from './structure-policy';

export type { ScreenRefreshHandler, Tracking };
export type Ancestor = ScreenBaseBreadcrumb;

export type PageAction = {
  readonly task: 'refresh' | 'sign-out' | 'find-friends' | 'mark-read';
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
} as const satisfies Record<
  PageAction['task'],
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
  operation: () => Promise<void | 'declined' | (() => void)>;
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
  const content = children(() => props.children);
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
      {content()}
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

export type Place =
  | 'home'
  | 'spaces'
  | 'profile'
  | 'search'
  | { readonly inbox: () => () => number };

function unreadBadge(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count > 99 ? '99+' : String(count);
}

const InboxUnreadContext = createContext<() => number>(() => 0);

function NotificationsBadgedArt(props: IconProps): JSX.Element {
  const unread = useContext(InboxUnreadContext);
  return (
    <BadgedIcon badge={unreadBadge(unread())}>
      <NotificationsArt size={props.size} />
    </BadgedIcon>
  );
}

function navigationArt(place: Place): IconComponent {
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
  if (props.scope === 'administration')
    return (
      <AppFrameChromeProvider screenNavigation={false}>
        <AppFrame>{props.children}</AppFrame>
      </AppFrameChromeProvider>
    );
  return (
    <ApplicationNavigation value="application">
      <AppFrameChromeProvider
        screenNavigation
        globalStatus={props.status}
        notifications={props.notifications}
        globalTrailing={
          <Section purpose="heading">
            {props.status}
            {props.account}
          </Section>
        }
      >
        <AppFrame header={props.navigation}>{props.children}</AppFrame>
      </AppFrameChromeProvider>
    </ApplicationNavigation>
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

function inboxName(label: string, place: Place): string {
  const badge =
    typeof place === 'object' ? unreadBadge(place.inbox()()) : undefined;
  return badge === undefined ? label : `${badge} ${label}`;
}

function readInboxUnread(routes: readonly Route[]): number {
  const inbox = routes.find(
    (route) => typeof route.destination === 'object'
  )?.destination;
  return typeof inbox === 'object' ? inbox.inbox()() : 0;
}

export function Navigation<T extends Route>(
  props: NavigationProps<T>
): JSX.Element {
  const location = useActivityLocation();
  const { t } = useLingui();
  const items = createMemo(() =>
    props.routes.map((route) => {
      const activate = () => props.open(route);
      return {
        id: route.name,
        label: route.label,
        icon: navigationArt(route.destination),
        get accessibleLabel() {
          return inboxName(route.label, route.destination);
        },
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

import { Icon } from '@pkgs/ui-root-client-ts/icon';
import { IconButton } from '@pkgs/ui-root-client-ts/icon-button';
import { BellIcon } from '@pkgs/ui-root-client-ts/icons';
import { namedCommand } from './action-policy';

function NotificationsBellIcon(props: IconProps): JSX.Element {
  const unread = useContext(InboxUnreadContext);
  return (
    <BadgedIcon badge={unreadBadge(unread())}>
      <BellIcon size={props.size} />
    </BadgedIcon>
  );
}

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
  const symbol = createMemo(() => visitSymbol(props.destination));
  const inboxUnread = (): number =>
    typeof props.destination === 'object' ? props.destination.inbox()() : 0;
  const name = () => inboxName(props.label, props.destination);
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

import { CommandRegistryProvider } from '@pkgs/ui-root-client-ts/command-registry-context';
import { KeyboardShortcutScope } from '@pkgs/ui-root-client-ts/keyboard-shortcut-scope';
import { useCommandPalette } from '@pkgs/ui-root-client-ts/use-command-palette';

type TaskOwner = { readonly children: JSX.Element } & (
  | { subject: 'embedded'; active: boolean }
  | { subject: 'console'; active: boolean }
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
  if (props.subject === 'embedded')
    return (
      <KeyboardShortcutScope active={props.active}>
        {props.children}
      </KeyboardShortcutScope>
    );
  if (props.subject === 'console')
    return (
      <CommandRegistryProvider enableDefaultShortcuts={props.active}>
        {props.children}
      </CommandRegistryProvider>
    );
  const content = () => (
    <ScreenRefreshProvider value={props.onRefresh}>
      <CommandRegistryProvider enableDefaultShortcuts>
        <ActiveTasks>{props.tasks}</ActiveTasks>
        {props.children}
      </CommandRegistryProvider>
    </ScreenRefreshProvider>
  );
  return (
    <Show when={props.ownsInput} fallback={content()}>
      <KeyboardShortcutScope active>{content()}</KeyboardShortcutScope>
    </Show>
  );
}

export function useReturn(fallback: Href) {
  return useBreadcrumbNav()(fallback);
}
