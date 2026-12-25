import {
  type AppRouter,
  AppRouterProvider,
  StaticAppRouterProvider,
} from '@platform/ui-client/app-router';
import { OverlayPortalProvider } from '@platform/ui-client/overlay-portal';
import { ScreenFocusProvider } from '@platform/ui-client/screen-focus';
import {
  createScrollMemory,
  ScreenKeyContext,
  ScrollMemoryContext,
} from '@platform/ui-client/scroll';
import { SpinnerProvider } from '@platform/ui-client/spinner-context';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { TestViewportProvider } from '@platform/ui-client/test-viewport';
import {
  ThemeProvider,
  type UiCuePort,
  UiCueProvider,
} from '@platform/ui-client/theme-context';
import { ToastProvider } from '@platform/ui-client/toaster';
import { LOADING_FACE_DELAY_MS } from '@platform/ui-client/use-slow-loading';
import type { VirtualListViewport } from '@platform/ui-shared/virtual-list-types';
import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';

export type { UiCue } from '@platform/ui-client/theme-context';

type Subject = { readonly children: JSX.Element };
type Scope =
  | 'content'
  | 'task'
  | 'messages'
  | 'conversation'
  | 'workspace'
  | 'application';

type Task = Subject & {
  readonly scope?: Scope | undefined;
  readonly destination?: AppRouter | undefined;
  readonly collection?: VirtualListViewport | undefined;
};

export function TaskContext(
  props: Task & {
    readonly viewport?: VirtualListViewport;
  }
): JSX.Element {
  return (
    <ThemeProvider fixedLayout={props.viewport}>
      <TaskSession
        scope={props.scope}
        destination={props.destination}
        collection={props.collection}
      >
        {props.children}
      </TaskSession>
    </ThemeProvider>
  );
}

type Mount = (body: () => JSX.Element) => JSX.Element;
const scopes: Record<Scope, Mount> = {
  content: (body) => body(),
  task: (body) => <SurfaceStackProvider>{body()}</SurfaceStackProvider>,
  messages: (body) => <ToastProvider>{body()}</ToastProvider>,
  conversation: (body) => (
    <SurfaceStackProvider>
      <ToastProvider>{body()}</ToastProvider>
    </SurfaceStackProvider>
  ),
  workspace: (body) => (
    <OverlayPortalProvider>
      <SurfaceStackProvider>{body()}</SurfaceStackProvider>
    </OverlayPortalProvider>
  ),
  application: (body) => (
    <OverlayPortalProvider>
      <SurfaceStackProvider>
        <ToastProvider>{body()}</ToastProvider>
      </SurfaceStackProvider>
    </OverlayPortalProvider>
  ),
};

export function TaskSession(props: Task): JSX.Element {
  const mount = untrack(() => scopes[props.scope ?? 'task']);
  return mount(() => (
    <TaskDestination task={props}>{props.children}</TaskDestination>
  ));
}

function TaskDestination(
  props: Subject & { readonly task: Task }
): JSX.Element {
  const router = untrack(() => props.task.destination);
  const collection = untrack(() => props.task.collection);
  const body = () =>
    collection ? (
      <TestViewportProvider value={collection}>
        {props.children}
      </TestViewportProvider>
    ) : (
      props.children
    );
  return router ? (
    <StaticAppRouterProvider router={router}>{body()}</StaticAppRouterProvider>
  ) : (
    body()
  );
}

export function NavigationSession(
  props: Subject & {
    readonly history: 'browser' | 'memory';
  }
): JSX.Element {
  return (
    <AppRouterProvider documentHistory={props.history === 'browser'}>
      {props.children}
    </AppRouterProvider>
  );
}

export function FeedbackRecorder(
  props: Subject & {
    readonly record: UiCuePort;
  }
): JSX.Element {
  return <UiCueProvider value={props.record}>{props.children}</UiCueProvider>;
}

export {
  CONNECTION_SETTLE_MS,
  createSettledConnectionCause,
  hearConnection,
  useConnectionCues,
} from '@platform/ui-client/status-icon-slot';

export function TaskHistory(
  props: Subject & { readonly current?: () => string }
): JSX.Element {
  const route = untrack(() => props.current);
  const content = () => (
    <ScreenFocusProvider>{props.children}</ScreenFocusProvider>
  );
  return route ? (
    <ScrollMemoryContext value={createScrollMemory(24)}>
      <ScreenKeyContext value={route}>{content()}</ScreenKeyContext>
    </ScrollMemoryContext>
  ) : (
    content()
  );
}

export function LaunchContext(
  props: Subject & { readonly opening?: (() => boolean) | undefined }
): JSX.Element {
  return (
    <SpinnerProvider quietActivity={props.opening}>
      {props.children}
    </SpinnerProvider>
  );
}

export function reachPendingState(clock: { advance: (ms: number) => void }) {
  clock.advance(LOADING_FACE_DELAY_MS);
}
export { hrefToPath } from '@platform/ui-shared/href';
