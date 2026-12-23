import {
  type AppRouter,
  AppRouterProvider,
  StaticAppRouterProvider,
} from '@pkgs/ui-root-client-ts/app-router';
import { OverlayPortalProvider } from '@pkgs/ui-root-client-ts/overlay-portal';
import { ScreenFocusProvider } from '@pkgs/ui-root-client-ts/screen-focus';
import {
  createScrollMemory,
  ScreenKeyContext,
  ScrollMemoryContext,
} from '@pkgs/ui-root-client-ts/scroll';
import { SpinnerProvider } from '@pkgs/ui-root-client-ts/spinner-context';
import { SurfaceStackProvider } from '@pkgs/ui-root-client-ts/surface-stack';
import { TestViewportProvider } from '@pkgs/ui-root-client-ts/test-viewport';
import {
  ThemeProvider,
  type UiCuePort,
  UiCueProvider,
} from '@pkgs/ui-root-client-ts/theme-context';
import { ToastProvider } from '@pkgs/ui-root-client-ts/toaster';
import { LOADING_FACE_DELAY_MS } from '@pkgs/ui-root-client-ts/use-slow-loading';
import type { VirtualListViewport } from '@pkgs/ui-root-shared-ts/virtual-list-types';
import type { JSX } from '@solidjs/web';
import { Show, untrack } from 'solid-js';

export type { UiCue } from '@pkgs/ui-root-client-ts/theme-context';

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
  return (
    <Show
      when={router}
      keyed
      fallback={
        <Show when={collection} keyed fallback={props.children}>
          {(viewport) => (
            <TestViewportProvider value={viewport}>
              {props.children}
            </TestViewportProvider>
          )}
        </Show>
      }
    >
      {(activeRouter) => (
        <StaticAppRouterProvider router={activeRouter}>
          <Show when={collection} keyed fallback={props.children}>
            {(viewport) => (
              <TestViewportProvider value={viewport}>
                {props.children}
              </TestViewportProvider>
            )}
          </Show>
        </StaticAppRouterProvider>
      )}
    </Show>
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
  const record: UiCuePort = (cue) => props.record(cue);
  return <UiCueProvider value={record}>{props.children}</UiCueProvider>;
}

export {
  CONNECTION_SETTLE_MS,
  createSettledConnectionCause,
  hearConnection,
  useConnectionCues,
} from '@pkgs/ui-root-client-ts/status-icon-slot';

export function TaskHistory(
  props: Subject & { readonly current?: () => string }
): JSX.Element {
  const route = untrack(() => props.current);
  const content = () => (
    <ScreenFocusProvider>{props.children}</ScreenFocusProvider>
  );
  return (
    <Show when={route} keyed fallback={content()}>
      {(currentRoute) => (
        <ScrollMemoryContext value={createScrollMemory(24)}>
          <ScreenKeyContext value={currentRoute}>{content()}</ScreenKeyContext>
        </ScrollMemoryContext>
      )}
    </Show>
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
export { hrefToPath } from '@pkgs/ui-root-shared-ts/href';
