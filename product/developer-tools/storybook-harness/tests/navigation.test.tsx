import { describe, expect, test } from 'bun:test';
import type { FramePort } from '@platform/clock-client/solid';
import { AppLogo, BrandScene, GamesArt } from '@platform/ui-client/app-logo';
import type { AppRouter } from '@platform/ui-client/app-router';
import {
  AppRouterProvider,
  StaticAppRouterProvider,
  useLocalSearchParams,
  useNavigationState,
  usePathname,
  useRouter,
} from '@platform/ui-client/app-router';
import { BrandIcon } from '@platform/ui-client/brand-icon';
import { ComposeProviders } from '@platform/ui-client/compose-providers';
import { useBreadcrumbNav } from '@platform/ui-client/use-breadcrumb-nav';
import { DINOSAUR } from '@platform/ui-shared/app-icon';
import { hrefToPath } from '@platform/ui-shared/href';
import { createRouter, memoryHistory } from '@solidjs/router';
import { fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import userEvent from '@testing-library/user-event';
import {
  createContext,
  createSignal,
  flush,
  type ParentProps,
  useContext,
} from 'solid-js';
import { renderUi } from './render';

describe('hrefToPath', () => {
  test('fills [tokens] and appends leftovers as a query string', () => {
    expect(hrefToPath('/x')).toBe('/x');
    expect(
      hrefToPath({
        pathname: '/space/[id]',
        params: { id: 'a b', tab: 'chat' },
      })
    ).toBe('/space/a%20b?tab=chat');
  });
});

function Screen(): JSX.Element {
  const router = useRouter();
  const pathname = usePathname();
  const params = useLocalSearchParams();
  return (
    <>
      <p class="text">{`path:${pathname()}`}</p>
      <p class="text">{`id:${params()['id'] ?? '-'} q:${params()['q'] ?? '-'}`}</p>
      <p class="text">{`back:${router.canGoBack() ? 'yes' : 'no'}`}</p>
      <button
        class="clickable clickableTint"
        type="button"
        onClick={() =>
          router.push({
            pathname: '/space/[id]',
            params: { id: '7', q: 'z' },
          })
        }
      >
        go
      </button>
      <button
        class="clickable clickableTint"
        type="button"
        onClick={() => router.back()}
      >
        back
      </button>
    </>
  );
}

function paintedFrame() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

describe('AppRouterProvider over @solidjs/router', () => {
  test('push / back / params / pathname', async () => {
    const user = userEvent.setup();
    const Router = createRouter({
      routes: [
        { path: '/', component: Screen },
        { path: '/space/:id', component: Screen },
      ],
      history: memoryHistory(),
    });
    renderUi(() => (
      <Router>
        {(p) => <AppRouterProvider>{p.children}</AppRouterProvider>}
      </Router>
    ));
    expect(screen.getByText('path:/')).toBeInTheDocument();
    expect(screen.getByText('back:no')).toBeInTheDocument();
    await user.click(screen.getByText('go'));
    expect(await screen.findByText('path:/space/7')).toBeInTheDocument();
    expect(screen.getByText('id:7 q:z')).toBeInTheDocument();
    expect(screen.getByText('back:yes')).toBeInTheDocument();
    // regression: duplicate-route-push-escapes-app
    await user.click(screen.getByText('go'));
    await user.click(screen.getByText('back'));
    expect(await screen.findByText('path:/')).toBeInTheDocument();
    expect(screen.getByText('back:no')).toBeInTheDocument();
  });
});

describe('a route change waits for paint', () => {
  test('a route change paints the current screen before building the next one', () => {
    const frames = paintedFrame();
    const Router = createRouter({
      routes: [
        { path: '/', component: Screen },
        { path: '/space/:id', component: Screen },
      ],
      history: memoryHistory(),
    });
    const view = renderUi(
      () => (
        <Router>
          {(p) => <AppRouterProvider>{p.children}</AppRouterProvider>}
        </Router>
      ),
      { frame: frames.port }
    );
    expect(screen.getByText('path:/')).toBeInTheDocument();
    fireEvent.click(screen.getByText('go'));
    flush();
    expect(screen.getByText('path:/')).toBeInTheDocument();
    expect(screen.queryByText('path:/space/7')).toBeNull();

    frames.paint();
    view.clock.advance(0);
    flush();

    expect(screen.getByText('path:/space/7')).toBeInTheDocument();
  });
});

describe('a query edit stays on the current screen', () => {
  function QueryScreen(): JSX.Element {
    const pathname = usePathname();
    const query = useNavigationState('q');
    return (
      <>
        <p class="text">{`path:${pathname()}`}</p>
        <p class="text">{`q:${query.value() ?? '-'}`}</p>
        <button
          class="clickable clickableTint"
          type="button"
          onClick={() => query.set('a')}
        >
          type
        </button>
      </>
    );
  }

  test('a query edit on the current screen is in the same paint', () => {
    const frames = paintedFrame();
    const Router = createRouter({
      routes: [{ path: '/', component: QueryScreen }],
      history: memoryHistory(),
    });
    renderUi(
      () => (
        <Router>
          {(p) => <AppRouterProvider>{p.children}</AppRouterProvider>}
        </Router>
      ),
      { frame: frames.port }
    );
    fireEvent.click(screen.getByText('type'));
    flush();
    expect(screen.getByText('q:a')).toBeInTheDocument();
    expect(screen.getByText('path:/')).toBeInTheDocument();
  });
});

describe('useBreadcrumbNav', () => {
  function fakeRouter(canGoBack: boolean): AppRouter & { calls: string[] } {
    const calls: string[] = [];
    return {
      calls,
      push: (h) => calls.push(`push:${hrefToPath(h)}`),
      replace: (h) => calls.push(`replace:${hrefToPath(h)}`),
      back: () => calls.push('back'),
      canGoBack: () => canGoBack,
    };
  }

  function Crumb(): JSX.Element {
    const nav = useBreadcrumbNav();
    return (
      <button
        class="clickable clickableTint"
        type="button"
        onClick={nav('/home')}
      >
        crumb
      </button>
    );
  }

  test('pops when possible, otherwise replaces to the fallback', async () => {
    const user = userEvent.setup();
    const canPop = fakeRouter(true);
    const cannot = fakeRouter(false);
    renderUi(() => (
      <>
        <StaticAppRouterProvider router={canPop}>
          <Crumb />
        </StaticAppRouterProvider>
        <StaticAppRouterProvider router={cannot}>
          <Crumb />
        </StaticAppRouterProvider>
      </>
    ));
    const [first, second] = screen.getAllByText('crumb');
    if (first === undefined || second === undefined) throw new Error('crumbs');
    await user.click(first);
    await user.click(second);
    expect(canPop.calls).toEqual(['back']);
    expect(cannot.calls).toEqual(['replace:/home']);
  });
});

test('the logo, tab and scene each crop the same portrait with their own mask', () => {
  const { container } = renderUi(() => (
    <>
      <AppLogo name="acme" />
      <GamesArt />
      <BrandScene />
    </>
  ));
  const marks = [...container.querySelectorAll('g[clip-path]')];
  expect(marks).toHaveLength(3);
  const masks = marks.map((mark) => mark.getAttribute('clip-path'));
  expect(new Set(masks).size).toBe(3);
  for (const mark of marks) {
    const mask = mark.closest('svg')?.querySelector('clipPath');
    expect(mask?.id).toBeTruthy();
    expect(mark.getAttribute('clip-path')).toBe(`url(#${mask?.id})`);
    const layers = Array.from(mark.querySelectorAll('path'), (path) => ({
      d: path.getAttribute('d'),
      fill: path.getAttribute('fill'),
    }));
    expect(layers).toEqual([...DINOSAUR]);
  }
});

describe('brand + providers', () => {
  test('AppLogo follows host-supplied artwork when the identity changes', () => {
    // regression: brand-artwork-not-configurable
    const [source, setSource] = createSignal('/first.svg');
    renderUi(() => <AppLogo name="acme" markSrc={source()} />);
    const mark = screen.getByRole('img', { name: 'acme' }).querySelector('img');
    expect(mark?.getAttribute('src')).toBe('/first.svg');
    setSource('/second.svg');
    flush();
    expect(mark?.getAttribute('src')).toBe('/second.svg');
  });

  test('AppLogo names the brand without taking over the page heading', () => {
    renderUi(() => <AppLogo name="acme" size="lg" />);
    const brand = screen.getByRole('img', { name: 'acme' });
    expect(brand).toHaveTextContent('acme');
    expect(brand.querySelector('svg')?.getAttribute('width')).toBe('32');
    expect(screen.queryByRole('heading')).toBeNull();
  });

  test('AppLogo mark-only still has an accessible name', () => {
    renderUi(() => <AppLogo name="acme" wordmark={false} />);
    expect(screen.getByRole('img', { name: 'acme' })).toBeTruthy();
    expect(screen.queryByText('acme')).toBeNull();
  });

  test('AppLogo wordmark-only shows the name without artwork', () => {
    renderUi(() => <AppLogo name="acme" mark={false} />);
    const brand = screen.getByRole('img', { name: 'acme' });
    expect(brand).toHaveTextContent('acme');
    expect(brand.querySelector('img, svg')).toBeNull();
  });

  // regression: google-brand-desaturated
  test('BrandIcon preserves the official full-color vendor artwork', () => {
    renderUi(() => (
      <BrandIcon name="google" size="md" dataSet={{ testid: 'g' }} />
    ));
    const wrapper = screen.getByTestId('g');
    const image = wrapper.querySelector('img');
    expect(image?.getAttribute('width')).toBe('20');
    expect(image?.getAttribute('height')).toBe('20');
    expect(image?.getAttribute('src')).toStartWith('data:image/webp;base64,');
    expect(wrapper.className).not.toContain('grayscale');
  });

  test('ComposeProviders nests outermost-first', () => {
    const Ctx = createContext<string[]>([]);
    const tag = (name: string) => (p: ParentProps) => {
      const outer = useContext(Ctx);
      return <Ctx value={[...outer, name]}>{p.children}</Ctx>;
    };
    function Leaf(): JSX.Element {
      return <p class="text">{useContext(Ctx).join('>')}</p>;
    }
    renderUi(() => (
      <ComposeProviders providers={[tag('a'), tag('b'), tag('c')]}>
        <Leaf />
      </ComposeProviders>
    ));
    expect(screen.getByText('a>b>c')).toBeInTheDocument();
  });
});
