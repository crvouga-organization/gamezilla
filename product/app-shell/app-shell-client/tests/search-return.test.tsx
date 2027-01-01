import { expect, mock, test } from 'bun:test';
import { createHarnessServerFetch } from '@product/app-root-client/app-server.example';
import {
  EXAMPLE_ACCOUNT_ID,
  exampleAuthClient,
  storeExampleSession,
} from '@product/app-root-client/app-session.example';
import { createClient } from '@product/app-root-client/create-client';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { APP } from '@product/app-shell-shared/app-subs';
import { Handles } from '@product/test-ids-shared/handles';
import { memoryHistory } from '@solidjs/router';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { harnessClientEnv } from './harness-client-env';

const loading = { timeout: 10_000 };

type Store = Awaited<ReturnType<typeof harnessClientEnv>>['env']['kv'];

function deviceWrites() {
  let reject = false;
  const wrap = (store: Store): Store => ({
    get: (key) => store.get(key),
    async put(key, record, mode) {
      if (reject && key.startsWith('search/history-')) {
        reject = false;
        throw new Error('Storage full');
      }
      await store.put(key, record, mode);
    },
    zap: (key) => store.zap(key),
    tx: (edit) => store.tx(edit),
  });
  return {
    wrap: (store: Store): Store => ({
      ...wrap(store),
      tx: (edit) => store.tx((tx) => edit(wrap(tx))),
    }),
    failNext: () => {
      reject = true;
    },
  };
}

async function searchApp(device?: ReturnType<typeof deviceWrites>) {
  const harness = await harnessClientEnv({ seed: 24 });
  const { env, session } = harness;
  const server = mock(
    createHarnessServerFetch(env.serverUrl, () => env.clock.now(), {
      searchPeople: { results: [] },
    }).fetch
  );
  await storeExampleSession(env.secureStorage, env.clock.now());
  const client = createClient(
    {
      ...env,
      kv: device?.wrap(env.kv) ?? env.kv,
      server,
      createAuthClient: () => exampleAuthClient('account', env.clock.now()),
    },
    { subs: APP_SUB_CLIENTS, loadApp: () => Promise.resolve(APP) }
  );
  const history = memoryHistory();
  const view = render(() => <client.App embedded history={history} />);
  const settle = async () => {
    await session.advanceTime(1_000);
    await session.waitForIdle();
  };
  return {
    history,
    settle,
    async open() {
      await settle();
      fireEvent.click(
        await screen.findByTestId(Handles.tabSearch, {}, loading)
      );
      await screen.findByTestId(Handles.searchInput, {}, loading);
    },
    async changeAccount(account = env.createId()) {
      await env.secureStorage.write('lastLocalAccountId', account);
      await settle();
      expect(env.secureStorage.getValue('lastLocalAccountId')).toBe(account);
    },
    sent: (term: string) =>
      server.mock.calls.some(
        ([, init]) => typeof init?.body === 'string' && init.body.includes(term)
      ),
    async [Symbol.asyncDispose]() {
      view.unmount();
      await client.close();
      await harness.dispose();
    },
  };
}

const publicSearch = () =>
  screen.getByRole('searchbox', { name: 'Search games and people' });
function resultsFor(field: HTMLElement) {
  const body = field
    .closest('[data-screen]')
    ?.querySelector('[data-component="ScreenBodyScrollView"]');
  if (!(body instanceof HTMLElement))
    throw new Error('Missing results scroller');
  return body;
}

function scrollResults(field: HTMLElement, top: number) {
  const body = resultsFor(field);
  body.scrollTop = top;
  fireEvent.scroll(body);
}

test('a blank Search offers lookup and recent queries without a second lobby', async () => {
  await using app = await searchApp();
  await app.open();
  const input = publicSearch();
  expect(input).toHaveValue('');
  expect(screen.getAllByRole('searchbox')).toHaveLength(1);
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByTestId('browse-games')).toBeNull();
  expect(screen.queryByTestId('open-personal-history')).toBeNull();
  expect(screen.queryByText('People you may know')).toBeNull();
  expect(screen.queryByText('Friend requests')).toBeNull();
  expect(app.history.get()).toBe('/search');
  const query = '  PuZ  ';
  fireEvent.input(input, { target: { value: query } });
  expect(screen.getAllByTestId(/^game-found-/).length).toBeGreaterThan(1);
  expect(screen.getByTestId('game-found-chess')).toBeVisible();
  expect(screen.getByTestId('game-found-numberlink')).toBeVisible();
  expect(publicSearch()).toHaveValue(query);
  await app.settle();
  expect(app.sent('PuZ')).toBe(true);
  fireEvent.input(input, { target: { value: '' } });
  expect(screen.queryByTestId('game-found')).toBeNull();
  expect(screen.queryByTestId('browse-games')).toBeNull();
  fireEvent.click(await screen.findByText('PuZ'));
  expect(publicSearch()).toHaveValue('PuZ');
  expect(screen.getByTestId('game-found-word-tiles')).toHaveTextContent(
    'puzzle'
  );
  expect(screen.queryByTestId('game-found-pong')).toBeNull();
}, 30_000);

test('account changes discard drafts and keep recent searches with their owner', async () => {
  await using app = await searchApp();
  await app.open();
  fireEvent.input(publicSearch(), { target: { value: 'puzzles' } });
  await app.settle();
  scrollResults(publicSearch(), 120);
  fireEvent.input(publicSearch(), { target: { value: 'private result' } });
  await app.changeAccount();
  await screen.findByTestId(Handles.searchInput);
  expect(publicSearch()).toHaveValue('');
  expect(screen.queryByTestId('personal-search')).toBeNull();
  expect(resultsFor(publicSearch()).scrollTop).toBe(0);
  expect(app.sent('private result')).toBe(false);
  expect(screen.queryByText('puzzles')).toBeNull();
  await app.changeAccount(EXAMPLE_ACCOUNT_ID);
  expect(await screen.findByText('puzzles')).toBeVisible();
  expect(publicSearch()).toHaveValue('');
}, 30_000);

test('a failed clear keeps the recent search until retry and a successful clear survives remount', async () => {
  const device = deviceWrites();
  await using app = await searchApp(device);
  await app.open();
  fireEvent.input(publicSearch(), { target: { value: 'morgan' } });
  await app.settle();
  fireEvent.input(publicSearch(), { target: { value: '' } });
  expect(await screen.findByText('morgan')).toBeVisible();
  const clear = () =>
    screen.getByRole('button', { name: 'Clear recent searches' });
  device.failNext();
  fireEvent.click(clear());
  await app.settle();
  const failure = /couldn.t clear recent searches/i;
  expect(await screen.findByText(failure)).toBeVisible();
  expect(screen.getByText('morgan')).toBeVisible();
  fireEvent.click(clear());
  await app.settle();
  expect(screen.queryByText(failure)).toBeNull();
  expect(screen.queryByText('morgan')).toBeNull();
  await app.changeAccount();
  await app.changeAccount(EXAMPLE_ACCOUNT_ID);
  expect(publicSearch()).toHaveValue('');
  expect(screen.queryByText('morgan')).toBeNull();
}, 30_000);
