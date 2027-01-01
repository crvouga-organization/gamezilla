import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import {
  useDeviceBack,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { NavigationSession } from '@platform/ui-semantic-client/testing';
import { createEmbeddedHistory } from '@product/app-root-client/embedded-history';
import { createRouter } from '@solidjs/router';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

test('embedded Back reaches the active screen while Minimize and History leave it alone', async () => {
  const history = createEmbeddedHistory();
  const back = mock(() => undefined);
  function Lobby() {
    const router = useRouter();
    return (
      <SampleAction run={() => router.push('/space')}>Open space</SampleAction>
    );
  }
  function Space() {
    const router = useRouter();
    useDeviceBack(() => back, '/');
    return <SampleAction run={router.back}>Minimize</SampleAction>;
  }
  const Router = createRouter({
    history,
    routes: [
      { path: '/', component: Lobby },
      { path: '/space', component: Space },
      { path: '/history', component: () => <Observation>History</Observation> },
    ],
  });
  renderWithI18n(() => (
    <Router>
      {(route) => (
        <NavigationSession history="memory">{route.children}</NavigationSession>
      )}
    </Router>
  ));

  fireEvent.click(await screen.findByText('Open space'));
  const minimize = await screen.findByText('Minimize');
  history.back();
  expect(back).toHaveBeenCalledTimes(1);
  expect(history.get()).toBe('/space');

  fireEvent.click(minimize);
  await screen.findByText('Open space');
  expect(history.get()).toBe('/');
  history.forward();
  await screen.findByText('Minimize');
  history.set({ value: '/history' });
  await screen.findByText('History');
  history.back();
  await screen.findByText('Minimize');
  expect(back).toHaveBeenCalledTimes(1);
  history.go(-1);
  expect(back).toHaveBeenCalledTimes(2);
  expect(history.get()).toBe('/space');
});
