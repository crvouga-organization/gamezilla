import { describe, expect, mock, spyOn, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import {
  type AppRouter,
  AppRouterProvider,
  useNavigationState,
  usePathname,
  useRouter,
} from '@pkgs/ui-root-client-ts/app-router';
import { ModalContent } from '@pkgs/ui-root-client-ts/modal-content';
import { usePendingOperation } from '@pkgs/ui-root-client-ts/pending-navigation';
import {
  type ScrollMemory,
  useScrollMemory,
} from '@pkgs/ui-root-client-ts/scroll';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { createRouter, memoryHistory } from '@solidjs/router';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createEffect, createRoot, createSignal, flush } from 'solid-js';

function TestScreen(props: { readonly label: string }): JSX.Element {
  return <div data-screen={props.label}>{props.label}</div>;
}

const TEST_ROUTES = [
  { path: '/', component: () => <TestScreen label="home" /> },
  { path: '/search', component: () => <TestScreen label="search" /> },
  { path: '/more', component: () => <TestScreen label="more" /> },
  { path: '/more/account', component: () => <TestScreen label="account" /> },
];

function mountRouterApp(options?: {
  readonly initialPath?: string;
  readonly frame?: FramePort;
  readonly blocked?: () => boolean;
}) {
  const history = memoryHistory();
  history.set({ value: options?.initialPath ?? '/' });
  let routerRef: AppRouter | undefined;
  let pathRef: (() => string) | undefined;
  let navStateRef: ReturnType<typeof useNavigationState> | undefined;
  let scrollMemoryRef: ScrollMemory | undefined;

  function Capture(): JSX.Element {
    routerRef = useRouter();
    pathRef = usePathname();
    navStateRef = useNavigationState('filter');
    scrollMemoryRef = useScrollMemory();
    if (options?.blocked !== undefined) {
      usePendingOperation(options.blocked, () => undefined);
    }
    return null;
  }

  const Router = createRouter({ history, routes: TEST_ROUTES });

  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={options?.frame}>
      <Router>
        {(route) => (
          <AppRouterProvider>
            <Capture />
            {route.children}
          </AppRouterProvider>
        )}
      </Router>
    </ClockProvider>
  ));

  return {
    clock,
    view,
    router: () => {
      if (routerRef === undefined) throw new Error('router not mounted');
      return routerRef;
    },
    pathname: () => {
      if (pathRef === undefined) throw new Error('pathname not mounted');
      return pathRef();
    },
    navState: () => {
      if (navStateRef === undefined) throw new Error('navState not mounted');
      return navStateRef;
    },
    scrollMemory: () => {
      if (scrollMemoryRef === undefined)
        throw new Error('scrollMemory not mounted');
      return scrollMemoryRef;
    },
  };
}

test('push, replace, query updates, and back bypass browser view transitions', () => {
  const start = mock(() => undefined);
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: start,
  });
  const app = mountRouterApp();
  try {
    app.router().push('/more');
    flush();
    expect(app.pathname()).toBe('/more');
    app.router().replace('/more/account');
    flush();
    expect(app.pathname()).toBe('/more/account');
    app.navState().set('chess');
    flush();
    expect(app.navState().value()).toBe('chess');
    app.router().back();
    flush();
    expect(app.pathname()).toBe('/');
    expect(start).not.toHaveBeenCalled();
  } finally {
    app.view.unmount();
    Reflect.deleteProperty(document, 'startViewTransition');
  }
});

describe('navigation scroll preservation and guards', () => {
  test('preserves scroll memory on back navigation and forgets on forward push', () => {
    const app = mountRouterApp();
    const sibling = mountRouterApp();
    const memory = app.scrollMemory();
    memory.remember('/', 420);
    memory.remember('/more', 180);
    sibling.scrollMemory().remember('/more', 999);

    app.router().push('/more');
    expect(memory.recall('/more')).toBe(0);
    expect(memory.recall('/')).toBe(420);
    expect(sibling.scrollMemory().recall('/more')).toBe(999);

    app.router().back();
    expect(memory.recall('/')).toBe(420);
    app.view.unmount();
    sibling.view.unmount();
  });

  test('does not start a transition when pending-operation guard blocks navigation', () => {
    const [blocked, setBlocked] = createSignal(true);
    const app = mountRouterApp({ blocked });

    app.router().push('/more');
    expect(app.pathname()).toBe('/');

    setBlocked(false);
    flush();
    app.router().push('/more');
    flush();
    expect(app.pathname()).toBe('/more');
    app.view.unmount();
  });
});

describe('modal and sheet directional transitions', () => {
  test('ModalContent applies directional motion classes for bottom sheets, side drawers, and modals', () => {
    const view = render(() => (
      <ThemeProvider>
        <ModalContent edge="bottom" dataSet={{ testId: 'bottom-sheet' }}>
          <span>Bottom</span>
        </ModalContent>
        <ModalContent edge="side" dataSet={{ testId: 'side-drawer' }}>
          <span>Side</span>
        </ModalContent>
        <ModalContent dataSet={{ testId: 'center-modal' }}>
          <span>Modal</span>
        </ModalContent>
      </ThemeProvider>
    ));

    const panels = view.container.querySelectorAll(
      '[data-component="ModalContent"]'
    );
    expect(panels).toHaveLength(3);
    expect(panels[0]?.classList.contains('sheetBottomEnter')).toBe(true);
    expect(panels[1]?.classList.contains('sheetSideEnter')).toBe(true);
    expect(panels[2]?.classList.contains('dialogEnter')).toBe(true);
    view.unmount();
  });
});

test('redirect events sample the address without replaying when the route changes', () => {
  const app = mountRouterApp({ initialPath: '/?other=kept#here' });
  const [intent, send] = createSignal('idle');
  const warn = spyOn(console, 'warn');
  const error = spyOn(console, 'error');
  const navigate = (value: string) => {
    if (value === 'filter') app.navState().set('chess');
    if (value === 'push') app.router().push('/more');
    if (value === 'replace') app.router().replace('/search');
  };
  const observed: string[] = [];
  const dispose = createRoot((dispose) => {
    createEffect(intent, navigate);
    createEffect(
      () => app.router().currentHref?.() ?? '',
      (href) => {
        observed.push(href);
      }
    );
    return dispose;
  });
  try {
    flush();
    send('filter');
    flush();
    send('push');
    flush();
    send('replace');
    flush();
    app.router().back();
    flush();
    expect(observed).toEqual([
      '/?other=kept#here',
      '/?other=kept&filter=chess#here',
      '/more',
      '/search',
      '/?other=kept&filter=chess#here',
    ]);
    expect(app.router().canGoBack()).toBe(false);
    const logs = [...warn.mock.calls, ...error.mock.calls].flat().map(String);
    expect(
      logs.filter((line) => line.includes('STRICT_READ_UNTRACKED'))
    ).toEqual([]);
  } finally {
    dispose();
    app.view.unmount();
    warn.mockRestore();
    error.mockRestore();
  }
});

test('a repeated push before paint creates one back entry', () => {
  let paint: ((timestamp: number) => void) | undefined;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request(callback) {
      paint = callback;
      return 1;
    },
    cancel() {
      paint = undefined;
    },
  };
  const app = mountRouterApp({ frame });
  const commit = () => {
    paint?.(0);
    app.clock.advance(0);
    flush();
  };
  try {
    app.router().push('/more');
    app.router().push('/more');
    expect(app.pathname()).toBe('/');
    commit();
    expect(app.pathname()).toBe('/more');
    expect(app.router().canGoBack()).toBe(true);
    app.router().back();
    commit();
    expect(app.pathname()).toBe('/');
    expect(app.router().canGoBack()).toBe(false);
  } finally {
    app.view.unmount();
  }
});
