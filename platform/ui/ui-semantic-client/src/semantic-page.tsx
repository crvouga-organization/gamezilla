import { Button } from '@platform/ui-client/button';
import { CollectionScreen } from '@platform/ui-client/collection-screen';
import { ContentScreen } from '@platform/ui-client/content-screen';
import { HouseIcon, PlusIcon, RefreshCwIcon } from '@platform/ui-client/icons';
import { MenuScreen } from '@platform/ui-client/menu-screen';
import { usePendingNavigation } from '@platform/ui-client/pending-navigation';
import {
  type ScreenRefreshHandler,
  ScreenRefreshProvider,
  useScreenRefresh,
} from '@platform/ui-client/pull-to-refresh';
import { ScreenBase, useInsideScreen } from '@platform/ui-client/screen-base';
import { useScreenBasePrimaryAction } from '@platform/ui-client/screen-base-primary-action';
import type {
  ScreenBaseAction,
  ScreenBaseBreadcrumb,
  ScreenBasePrimaryAction,
} from '@platform/ui-client/screen-base-types';
import { useScreenActive } from '@platform/ui-client/screen-focus';
import { useBreadcrumbNav } from '@platform/ui-client/use-breadcrumb-nav';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import type { Href } from '@platform/ui-shared/href';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  Match,
  onSettled,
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
      /**
       * The page's main command. The frame places it: at the foot of a
       * phone, directly after the content on wide layouts.
       */
      decision?: JSX.Element;
    }
);

function usePageRefresh(props: PageProps) {
  const screenRefresh = useScreenRefresh();
  return (): ScreenRefreshHandler | undefined => {
    if (props.onRefresh === false) return undefined;
    if (props.onRefresh !== undefined) return props.onRefresh;
    const action = props.actions?.find((entry) => entry.task === 'refresh');
    if (action !== undefined) return () => action.run();
    return pagePlan(props.purpose).refreshable ? screenRefresh() : undefined;
  };
}

/**
 * A routed task. Its trail supplies the page title and ancestor destinations.
 * An `arriving` page inside a page that already stands is only its content.
 */
export function Page(props: PageProps): JSX.Element {
  const inside = useInsideScreen();
  const actions = usePageActions(props);
  const refresh = usePageRefresh(props);
  const plan = () => pagePlan(props.purpose);
  return (
    <Switch
      fallback={
        <ContentScreen
          screenId={props.route}
          breadcrumbs={props.trail}
          actions={actions()}
          dataSet={
            props.purpose === 'document'
              ? { ...props.dataSet, document: 'true' }
              : props.dataSet
          }
          width={plan().measure}
          titlePlacement={plan().title}
          footer={props.decision}
          onRefresh={refresh()}
        >
          {props.children}
        </ContentScreen>
      }
    >
      <Match when={inside && props.purpose === 'arriving'}>
        {props.children}
      </Match>
      <Match when={'independent' in plan()}>
        <ScreenBase
          screenId={props.route}
          breadcrumbs={props.trail}
          titlePlacement={plan().title}
          actions={actions()}
          dataSet={props.dataSet}
          content={() => props.children}
        />
      </Match>
      <Match when={plan().groups}>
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
      </Match>
    </Switch>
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

import { BadgedIcon } from '@platform/ui-client/badged-icon';
import type { IconComponent } from '@platform/ui-client/create-icon';
import {
  GamesArt,
  NotificationsArt,
  ProfileArt,
  SearchArt,
} from '@platform/ui-client/illustration-nav';
import { inboxCount } from './semantic-content';

export type Place =
  | 'home'
  | 'spaces'
  | 'profile'
  | 'search'
  | { readonly inbox: () => () => number };

const InboxUnreadContext = createContext<(() => number) | undefined>(undefined);

function withInboxBadge(Mark: IconComponent): IconComponent {
  return (props) => {
    const unread = useContext(InboxUnreadContext);
    return (
      <BadgedIcon
        intent="destructive"
        badge={unread === undefined ? undefined : inboxCount.badge(unread())}
      >
        <Mark size={props.size} />
      </BadgedIcon>
    );
  };
}

const NotificationsBadgedArt = withInboxBadge(NotificationsArt);
const navigationIcons = {
  home: HouseIcon,
  spaces: GamesArt,
  profile: ProfileArt,
  search: SearchArt,
};

function navigationArt(place: Place, inbox = NotificationsBadgedArt) {
  return typeof place === 'object' ? inbox : navigationIcons[place];
}

import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  AppBar,
  ApplicationNavigation,
  useActivityLocation,
} from '@platform/ui-client/app-bar';
import { AppFrame } from '@platform/ui-client/app-frame';
import {
  AppFrameChromeProvider,
  useSetAppFrameHeader,
} from '@platform/ui-client/app-frame-chrome';
import { AppLogo } from '@platform/ui-client/app-logo';
import { BottomTabBar } from '@platform/ui-client/bottom-tab-bar';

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
          <Section purpose="bar">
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

export function useActivityNavigation(entered?: Accessor<boolean>): void {
  useSetAppFrameHeader(false, entered);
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
  const inbox = routes.find((route) => typeof route.destination === 'object');
  return inbox ? inboxCount.at(inbox.destination) : 0;
}

export function Navigation<T extends Route>(
  props: NavigationProps<T>
): JSX.Element {
  const location = useActivityLocation();
  const { t } = useLingui();
  const named = inboxCount.useName();
  const items = createMemo(() =>
    props.routes.map((route) => {
      const activate = () => props.open(route);
      return {
        id: route.name,
        label: route.label,
        get accessibleLabel() {
          return named(route.label, inboxCount.at(route.destination));
        },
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

import { Icon } from '@platform/ui-client/icon';
import { IconButton } from '@platform/ui-client/icon-button';
import { BellIcon } from '@platform/ui-client/icons';
import { namedCommand } from './action-policy';

const InboxBell = withInboxBadge(BellIcon);

export function Visit(props: {
  destination: Place;
  label: string;
  run: () => void;
  testId: string;
}): JSX.Element {
  const mode = useLayoutMode();
  const named = inboxCount.useName();
  const symbol = createMemo(() => navigationArt(props.destination, InboxBell));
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

import { AppRouterProvider } from '@platform/ui-client/app-router';
import { OverlayPortalProvider } from '@platform/ui-client/overlay-portal';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import {
  ThemeProvider,
  type UiCuePort,
  UiCueProvider,
  useUiCue,
} from '@platform/ui-client/theme-context';
import { ToastProvider } from '@platform/ui-client/toaster';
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

const reportCues = new WeakMap<Document, UiCuePort>();

function ReportCueBridge(): JSX.Element {
  const emit = useUiCue();
  if (typeof document === 'undefined') return null;
  const application = document.createComment('report cues');
  const forward: UiCuePort = (cue) => application.isConnected && emit(cue);
  onSettled(() => {
    const target = application.ownerDocument;
    reportCues.set(target, forward);
    return () => {
      if (reportCues.get(target) === forward) reportCues.delete(target);
    };
  });
  return application;
}

type InteractionHostProps = { readonly children: JSX.Element } & (
  | { readonly scope: 'application' | 'embedded' | 'recovery' | 'simulation' }
  | { readonly scope: 'report'; readonly document: Document }
);

export function InteractionHost(props: InteractionHostProps): JSX.Element {
  const toasts = () => <ToastProvider>{props.children}</ToastProvider>;
  const stack = () => <SurfaceStackProvider>{toasts()}</SurfaceStackProvider>;
  if (props.scope === 'recovery') return toasts();
  if (props.scope === 'simulation')
    return (
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        {stack()}
      </ThemeProvider>
    );
  const layer = () => (
    <OverlayPortalProvider containFixedPortals={props.scope === 'embedded'}>
      <Show when={props.scope === 'application'}>
        <ReportCueBridge />
      </Show>
      {stack()}
    </OverlayPortalProvider>
  );
  if (props.scope !== 'report') return layer();
  const emit: UiCuePort = (cue) => reportCues.get(props.document)?.(cue);
  return <UiCueProvider value={emit}>{layer()}</UiCueProvider>;
}

import { CommandRegistryProvider } from '@platform/ui-client/command-registry-context';
import { KeyboardShortcutScope } from '@platform/ui-client/keyboard-shortcut-scope';
import { useCommandPalette } from '@platform/ui-client/use-command-palette';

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
