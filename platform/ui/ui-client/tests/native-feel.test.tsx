import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { LIBRARY_COMPLAINTS } from '@platform/test-page-client/library-complaints';
import {
  type AppRouter,
  AppRouterProvider,
  useRouter,
} from '@platform/ui-client/app-router';
import { ModalBackdrop } from '@platform/ui-client/modal-backdrop';
import { ModalContent } from '@platform/ui-client/modal-content';
import {
  useOptionalNavigationTransition,
  useRegisterModalPrefixes,
  useRegisterTabPaths,
} from '@platform/ui-client/navigation-transition';
import { KeepAlivePane } from '@platform/ui-client/screen-focus';
import { Tabs } from '@platform/ui-client/tabs';
import {
  ThemeProvider,
  type UiCue,
  UiCueProvider,
} from '@platform/ui-client/theme-context';
import { createRouter, memoryHistory } from '@solidjs/router';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, Show } from 'solid-js';
import { installNativeTouchFeedback } from '../src/press-feedback';
import { ScreenBaseCompact } from '../src/screen-base-compact/index';
import { preloadSwipeDismiss } from '../src/swipe-dismiss';

beforeAll(preloadSwipeDismiss);

afterEach(() => {
  cleanup();
  mock.restore();
});

function setRect(
  el: Element,
  rect: Partial<DOMRect> & { width: number; height: number }
): void {
  const left = rect.left ?? 0;
  const top = rect.top ?? 0;
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      x: left,
      y: top,
      left,
      top,
      right: left + rect.width,
      bottom: top + rect.height,
      width: rect.width,
      height: rect.height,
      toJSON: () => ({}),
    }),
  });
}

function touchPoint(
  pointerId: number,
  clientX: number,
  clientY: number
): PointerEventInit {
  return {
    pointerId,
    pointerType: 'touch',
    button: 0,
    isPrimary: true,
    clientX,
    clientY,
  };
}

function mountStackProbe() {
  const history = memoryHistory();
  history.set({ value: '/' });
  let router: AppRouter | undefined;
  let nav: ReturnType<typeof useOptionalNavigationTransition>;
  function Probe(): JSX.Element {
    router = useRouter();
    nav = useOptionalNavigationTransition();
    useRegisterTabPaths(() => ['/', '/games', '/more']);
    return null;
  }
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => <div>Home</div> },
      { path: '/games', component: () => <div>Games</div> },
      { path: '/more', component: () => <div>More</div> },
      { path: '/more/account', component: () => <div>Account</div> },
      { path: '/more/security', component: () => <div>Security</div> },
    ],
  });
  const { clock, timers } = createHarnessClock();
  render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Router>
        {(route) => (
          <AppRouterProvider>
            <Probe />
            {route.children}
          </AppRouterProvider>
        )}
      </Router>
    </ClockProvider>
  ));
  return { router: () => router, nav: () => nav };
}

function EdgeBackSubScreen(): JSX.Element {
  return (
    <ScreenBaseCompact
      screenId="account"
      breadcrumbs={[
        { name: 'More', href: '/' },
        { name: 'Account', href: '/account' },
      ]}
      content={() => <div>Account settings</div>}
    />
  );
}

function EdgeBackShell(props: { children?: JSX.Element }): JSX.Element {
  const router = useRouter();
  const nav = useOptionalNavigationTransition();
  const [activeRoot, setActiveRoot] = createSignal(true);
  const [showSub, setShowSub] = createSignal(false);
  return (
    <div>
      <button
        type="button"
        data-testid="go-sub"
        onClick={() => {
          router.push('/account');
          setActiveRoot(false);
          setShowSub(true);
        }}
      >
        Go
      </button>
      <KeepAlivePane
        paneId="__tabs__"
        active={activeRoot}
        underlayFor={() => !activeRoot() && nav?.previousPath() !== undefined}
      >
        <KeepAlivePane paneId="/" active={() => true}>
          <div>Primary tab content</div>
        </KeepAlivePane>
      </KeepAlivePane>
      <Show when={showSub()} fallback={props.children}>
        <EdgeBackSubScreen />
      </Show>
    </div>
  );
}

function mountEdgeBackHarness() {
  const history = memoryHistory();
  history.set({ value: '/' });
  const cues: UiCue[] = [];
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: () => null },
      { path: '/account', component: () => null },
    ],
  });
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        <UiCueProvider value={(cue) => cues.push(cue)}>
          <Router>
            {(route) => (
              <AppRouterProvider>
                <EdgeBackShell>{route.children}</EdgeBackShell>
              </AppRouterProvider>
            )}
          </Router>
        </UiCueProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  return { view, cues };
}

function queryHtml(root: ParentNode, selector: string): HTMLElement {
  const el = root.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Expected HTMLElement matching ${selector}`);
  }
  return el;
}

describe('navigation transition stack and interactive edge-back', () => {
  test('tracks push, tab, replace, pop, and skipNextTransition directions', () => {
    const { router, nav } = mountStackProbe();
    expect(nav()?.direction()).toBe('initial');

    router()?.push('/games');
    flush();
    expect(nav()?.direction()).toBe('tab');
    expect(nav()?.previousPath()).toBeUndefined();

    router()?.push('/more/account');
    flush();
    expect(nav()?.direction()).toBe('push');
    expect(nav()?.previousPath()).toBe('/games');

    router()?.replace('/more/security');
    flush();
    expect(nav()?.direction()).toBe('replace');

    router()?.replace('/more');
    flush();
    expect(nav()?.direction()).toBe('pop');

    router()?.push('/more/account');
    flush();
    router()?.back();
    flush();
    expect(nav()?.direction()).toBe('pop');

    router()?.push('/more/account');
    flush();
    nav()?.skipNextTransition();
    router()?.back();
    flush();
    expect(nav()?.direction()).toBe('initial');
  });

  test('treats pushing back to an ancestor route or primary tab as a pop', () => {
    const { router, nav } = mountStackProbe();
    router()?.push('/more');
    flush();
    router()?.push('/more/account');
    flush();
    router()?.push('/more/security');
    flush();
    router()?.push('/more/account');
    flush();
    expect(nav()?.direction()).toBe('pop');
    expect(nav()?.previousPath()).toBe('/more');

    router()?.push('/games');
    flush();
    expect(nav()?.direction()).toBe('pop');
    expect(nav()?.previousPath()).toBeUndefined();
  });
});

describe('registered tab paths and modal prefixes', () => {
  test('re-registers tab paths and modal prefixes when they change, and unregisters on unmount', () => {
    const history = memoryHistory();
    history.set({ value: '/' });
    const [tabPaths, setTabPaths] = createSignal<readonly string[]>([
      '/',
      '/games',
    ]);
    const [modalPrefixes, setModalPrefixes] = createSignal<readonly string[]>([
      '/modal',
    ]);
    let nav: ReturnType<typeof useOptionalNavigationTransition>;
    function Probe(): JSX.Element {
      nav = useOptionalNavigationTransition();
      useRegisterTabPaths(tabPaths);
      useRegisterModalPrefixes(modalPrefixes);
      return null;
    }
    const Router = createRouter({
      history,
      routes: [
        { path: '/', component: () => <div>Home</div> },
        { path: '/games', component: () => <div>Games</div> },
        { path: '/more', component: () => <div>More</div> },
        { path: '/modal', component: () => <div>Modal</div> },
      ],
    });
    const { clock, timers } = createHarnessClock();
    render(() => (
      <ClockProvider clock={clock} timers={timers}>
        <Router>
          {(route) => (
            <AppRouterProvider>
              <Probe />
              {route.children}
            </AppRouterProvider>
          )}
        </Router>
      </ClockProvider>
    ));
    flush();
    expect(nav?.isTabPath('/games')).toBe(true);
    expect(nav?.isTabPath('/more')).toBe(false);
    expect(nav?.isModalPath('/modal/child')).toBe(true);

    setTabPaths(['/more']);
    setModalPrefixes(['/sheet']);
    flush();
    expect(nav?.isTabPath('/more')).toBe(true);
    expect(nav?.isTabPath('/games')).toBe(false);
    expect(nav?.isModalPath('/sheet/child')).toBe(true);
    expect(nav?.isModalPath('/modal/child')).toBe(false);

    cleanup();
    expect(nav?.isTabPath('/more')).toBe(false);
    expect(nav?.isModalPath('/sheet/child')).toBe(false);
  });
});
describe('interactive edge-back and underlay parallax', () => {
  test('reveals retained KeepAlivePane underlay during edge-swipe-back and emits threshold haptic', () => {
    const { view, cues } = mountEdgeBackHarness();
    fireEvent.click(view.getByTestId('go-sub'));
    flush();

    const sub = queryHtml(view.container, '[data-component="ScreenBase"]');
    const underlay = queryHtml(view.container, '[data-tab-pane="__tabs__"]');
    const nested = queryHtml(view.container, '[data-tab-pane="/"]');
    expect(sub.classList.contains('screenPushEnter')).toBe(true);
    setRect(sub, { width: 320, height: 640 });

    fireEvent.pointerDown(sub, touchPoint(1, 10, 200));
    fireEvent.pointerMove(sub, touchPoint(1, 60, 200));
    expect(sub).toHaveAttribute('data-swipe-edge-back');
    expect(underlay).toHaveAttribute('data-underlay-state', 'swiping');
    expect(underlay.classList.contains('absolute')).toBe(true);
    expect(nested.hidden).toBe(false);
    expect(nested).toHaveAttribute('data-tab-active', 'false');
    expect(underlay.style.transform).toContain('translate3d(');
    expect(underlay.style.getPropertyValue('--ui-swipe-progress')).toBe('');

    fireEvent.pointerMove(sub, touchPoint(1, 180, 200));
    expect(cues).toContain('pick');
    fireEvent.pointerUp(sub, touchPoint(1, 180, 200));
    expect(cues).toContain('back');
  });
});

describe('bottom sheet physics and scrim continuity', () => {
  test('bottom sheet keeps dragged scrim opacity on dismiss, emits threshold haptic, and rubber-bands upward', () => {
    const onClose = mock();
    const cues: UiCue[] = [];
    const view = render(() => (
      <ThemeProvider>
        <UiCueProvider value={(cue) => cues.push(cue)}>
          <ModalBackdrop edge="bottom" onClick={onClose}>
            <ModalContent edge="bottom">
              <div>Sheet body</div>
            </ModalContent>
          </ModalBackdrop>
        </UiCueProvider>
      </ThemeProvider>
    ));
    const sheet = queryHtml(view.container, '[data-component="ModalContent"]');
    const scrim = queryHtml(view.container, '[data-component="ModalScrim"]');
    setRect(sheet, { width: 360, height: 300 });

    fireEvent.pointerDown(sheet, touchPoint(1, 180, 200));
    fireEvent.pointerMove(sheet, touchPoint(1, 180, 215));
    expect(
      view.container.querySelector('.sheetOverscrollSkirt')
    ).not.toBeNull();

    fireEvent.pointerMove(sheet, touchPoint(1, 180, 140));
    expect(sheet.style.transform).toContain('translate3d(0px, -');

    fireEvent.pointerMove(sheet, touchPoint(1, 180, 360));
    expect(cues).toContain('pick');
    const opacityBeforeRelease = Number(scrim.style.opacity);
    expect(opacityBeforeRelease).toBeLessThan(1);

    fireEvent.pointerUp(sheet, touchPoint(1, 180, 360));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(scrim).toHaveAttribute('data-swipe-dismissing');
    expect(sheet.style.animationDuration).toMatch(/ms$/);
    expect(sheet.style.getPropertyValue('--ui-swipe-duration')).toBe('');
    expect(Number(scrim.style.opacity)).toBeCloseTo(opacityBeforeRelease, 2);
  });
});

function createOverflowingScroller() {
  const scroller = document.createElement('div');
  scroller.className = 'scroll';
  Object.defineProperty(scroller, 'scrollHeight', {
    configurable: true,
    value: 1000,
  });
  Object.defineProperty(scroller, 'clientHeight', {
    configurable: true,
    value: 300,
  });
  scroller.scrollTop = 240;
  const scrollToCalls: number[] = [];
  Object.defineProperty(scroller, 'scrollTo', {
    configurable: true,
    value: (opts: ScrollToOptions | number) => {
      const top = typeof opts === 'number' ? 0 : (opts.top ?? 0);
      scrollToCalls.push(top);
      scroller.scrollTop = top;
    },
  });
  const listBtn = document.createElement('button');
  listBtn.className = 'clickable';
  scroller.append(listBtn);
  document.body.append(scroller);
  return { scroller, listBtn, scrollToCalls };
}

describe('native touch press feedback and status-bar scroll-to-top', () => {
  test('highlights immediately outside scrollers and cancels on movement', () => {
    const dispose = installNativeTouchFeedback(document);
    try {
      const btn = document.createElement('button');
      btn.className = 'clickable';
      document.body.append(btn);
      fireEvent.pointerDown(btn, touchPoint(1, 20, 20));
      expect(btn).toHaveAttribute('data-touch-pressed', 'true');
      fireEvent.pointerMove(btn, touchPoint(1, 20, 40));
      expect(btn).not.toHaveAttribute('data-touch-pressed');
    } finally {
      dispose();
      document.body.replaceChildren();
    }
  });

  test('scroll-guards press highlights inside overflowing scrollers and handles status-bar scroll-to-top', () => {
    const dispose = installNativeTouchFeedback(document);
    try {
      const { scroller, listBtn, scrollToCalls } = createOverflowingScroller();
      fireEvent.pointerDown(listBtn, touchPoint(2, 40, 100));
      expect(listBtn).not.toHaveAttribute('data-touch-pressed');
      fireEvent.pointerMove(listBtn, touchPoint(2, 40, 130));
      fireEvent.pointerUp(listBtn, touchPoint(2, 40, 130));
      expect(listBtn).not.toHaveAttribute('data-touch-pressed');

      fireEvent.pointerDown(listBtn, touchPoint(3, 40, 100));
      fireEvent.pointerUp(listBtn, touchPoint(3, 40, 102));
      expect(listBtn).toHaveAttribute('data-touch-pressed', 'true');

      const PageEvent = eventConstructor(window);
      window.dispatchEvent(new PageEvent('app:status-bar-tap'));
      expect(scrollToCalls).toEqual([0]);
      expect(scroller.scrollTop).toBe(0);
    } finally {
      dispose();
      document.body.replaceChildren();
    }
  });
});

describe('tabs sliding active indicator', () => {
  test('positions without animation on initial measure and glides via GPU transform on tab switches', () => {
    const [tab, setTab] = createSignal<'one' | 'two'>('one');
    const view = render(() => (
      <ThemeProvider>
        <Tabs
          aria-label="Sections"
          value={tab()}
          onValueChange={setTab}
          items={[
            { value: 'one', label: 'One' },
            { value: 'two', label: 'Two' },
          ]}
        >
          {(v) => <div>{v}</div>}
        </Tabs>
      </ThemeProvider>
    ));
    const list = queryHtml(view.container, '[role="tablist"]');
    Object.defineProperty(list, 'clientWidth', {
      configurable: true,
      value: 220,
    });
    const buttons =
      view.container.querySelectorAll<HTMLElement>('[role="tab"]');
    const first = buttons[0];
    const second = buttons[1];
    if (!first || !second) throw new Error('Expected two tab buttons');
    Object.defineProperty(first, 'offsetLeft', {
      configurable: true,
      value: 0,
    });
    Object.defineProperty(first, 'offsetWidth', {
      configurable: true,
      value: 100,
    });
    Object.defineProperty(second, 'offsetLeft', {
      configurable: true,
      value: 100,
    });
    Object.defineProperty(second, 'offsetWidth', {
      configurable: true,
      value: 120,
    });

    setTab('two');
    flush();
    const indicator = queryHtml(view.container, '[data-slot="tab-indicator"]');
    expect(indicator.getAttribute('data-animate')).toBe('true');
    expect(indicator.style.transform).toContain('translate3d(108px, 0, 0)');
    expect(indicator.style.transform).toContain('scaleX(');
  });
});

describe('registering tab paths and modal prefixes', () => {
  test('registers reactive accessors without an untracked-read complaint', () => {
    const heard: string[] = [];
    const stop = LIBRARY_COMPLAINTS.listen((error) =>
      heard.push(String(error))
    );
    try {
      const [paths, setPaths] = createSignal<readonly string[]>([
        '/',
        '/games',
      ]);
      let nav: ReturnType<typeof useOptionalNavigationTransition>;
      function Probe(): JSX.Element {
        nav = useOptionalNavigationTransition();
        useRegisterTabPaths(paths);
        useRegisterModalPrefixes(() => ['/more']);
        return null;
      }
      const history = memoryHistory();
      history.set({ value: '/' });
      const Router = createRouter({
        history,
        routes: [
          { path: '/', component: () => <div>Home</div> },
          { path: '/games', component: () => <div>Games</div> },
        ],
      });
      const { clock, timers } = createHarnessClock();
      render(() => (
        <ClockProvider clock={clock} timers={timers}>
          <Router>
            {(route) => (
              <AppRouterProvider>
                <Probe />
                {route.children}
              </AppRouterProvider>
            )}
          </Router>
        </ClockProvider>
      ));
      flush();
      expect(nav?.isTabPath('/games')).toBe(true);
      expect(nav?.isModalPath('/more/account')).toBe(true);
      setPaths(['/']);
      flush();
      expect(
        heard.filter((entry) => entry.includes('STRICT_READ_UNTRACKED'))
      ).toEqual([]);
    } finally {
      stop();
    }
  });
});
