import { expect, test } from 'bun:test';
import { eventConstructor } from '@pkgs/bun-test-solid-client-ts/native-event';
import {
  AppRouterProvider,
  useRouter,
} from '@pkgs/ui-root-client-ts/app-router';
import { useBreadcrumbNav } from '@pkgs/ui-root-client-ts/use-breadcrumb-nav';
import { browserHistory, createRouter } from '@solidjs/router';
import { fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { renderUi } from './render';

function Friends() {
  const router = useRouter();
  const back = useBreadcrumbNav();
  return (
    <>
      <button type="button" onClick={() => router.push('/profile/user/avery')}>
        Avery
      </button>
      <button type="button" onClick={back('/profile')}>
        Back
      </button>
    </>
  );
}

function openFriends() {
  const history = browserHistory();
  history.set({ value: '/profile/friends', replace: true, scroll: false });
  const Router = createRouter({
    history,
    routes: [
      { path: '/profile/friends', component: Friends },
      {
        path: '/profile/user/:userId',
        component: () => <output>Avery's profile</output>,
      },
      { path: '/profile', component: () => <output>My profile</output> },
    ],
  });
  return renderUi(() => (
    <Router>
      {(p) => (
        <AppRouterProvider documentHistory>{p.children}</AppRouterProvider>
      )}
    </Router>
  ));
}

function browserMoves(move: () => void) {
  const WindowEvent = eventConstructor(window);
  move();
  window.dispatchEvent(new WindowEvent('popstate'));
}

// regression: back-button-dead-after-browser-back
test('Back still goes up after the browser Back returned to the first screen', async () => {
  const view = openFriends();
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Avery' }));
    await screen.findByText("Avery's profile");
    browserMoves(() => window.history.back());
    fireEvent.click(await screen.findByRole('button', { name: 'Back' }));
    await screen.findByText('My profile');
    await waitFor(() => expect(window.location.pathname).toBe('/profile'));
  } finally {
    view.unmount();
  }
});

test('Back returns to the first screen after the browser went back and forward', async () => {
  const history = browserHistory();
  history.set({ value: '/list', replace: true, scroll: false });
  const Step = () => {
    const router = useRouter();
    return (
      <>
        <button type="button" onClick={() => router.push('/item')}>
          Open
        </button>
        <button
          type="button"
          onClick={() =>
            router.canGoBack() ? router.back() : router.replace('/fallback')
          }
        >
          Back
        </button>
      </>
    );
  };
  const Router = createRouter({
    history,
    routes: [
      { path: '/list', component: Step },
      { path: '/item', component: Step },
      { path: '/fallback', component: () => <output>Fallback</output> },
    ],
  });
  const view = renderUi(() => (
    <Router>
      {(p) => (
        <AppRouterProvider documentHistory>{p.children}</AppRouterProvider>
      )}
    </Router>
  ));
  const at = (path: string) =>
    waitFor(() => expect(window.location.pathname).toBe(path));
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await at('/item');
    browserMoves(() => window.history.back());
    await at('/list');
    browserMoves(() => window.history.forward());
    await at('/item');
    browserMoves(() =>
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    );
    await at('/list');
  } finally {
    view.unmount();
  }
});
