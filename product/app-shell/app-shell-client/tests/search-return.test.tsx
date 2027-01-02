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

async function searchApp(
  device?: ReturnType<typeof deviceWrites>,
  people: () => readonly unknown[] = () => []
) {
  const harness = await harnessClientEnv({ seed: 24 });
  const { env, session } = harness;
  const server = mock(
    createHarnessServerFetch(env.serverUrl, () => env.clock.now(), {
      get searchPeople() {
        return { results: people() };
      },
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
  const settle = async (ms = 1_000) => {
    await session.advanceTime(ms);
    await session.waitForIdle();
  };
  return {
    history,
    settle,
    denyNextLookup() {
      server.mockResolvedValueOnce(
        Response.json({ responses: [{ status: 'denied' }] })
      );
    },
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
  screen.getByRole('searchbox', { name: 'Explore people, spaces, and games' });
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

test('only a settled, active lookup rechecks whether a person is discoverable again', async () => {
  const morgan = {
    userId: '00000000-0000-4000-8000-000000000042',
    username: 'morgan',
    avatarConfig: null,
    displayName: null,
    locationLabel: null,
    playStyle: null,
  };
  let discoverable = false;
  const people = mock(() => (discoverable ? [morgan] : []));
  await using app = await searchApp(undefined, people);
  await app.open();
  const edit = (value: string) =>
    fireEvent.input(publicSearch(), { target: { value } });
  for (const term of ['mo', 'mor', 'morg', 'morgan']) {
    edit(term);
    await app.settle(50);
  }
  expect(people).not.toHaveBeenCalled();
  await app.settle();
  expect(people).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId(Handles.searchEmpty)).toBeVisible();
  edit(' morgan ');
  await app.settle();
  edit('');
  await app.settle();
  expect(people).toHaveBeenCalledTimes(1);

  discoverable = true;
  edit('morgan');
  await app.settle();
  expect(people).toHaveBeenCalledTimes(2);
  expect(await screen.findByTestId(Handles.friendAdd('morgan'))).toBeVisible();

  discoverable = false;
  edit('');
  await app.settle();
  edit('morgan');
  await app.settle();
  expect(people).toHaveBeenCalledTimes(3);
  expect(screen.queryByTestId(Handles.friendAdd('morgan'))).toBeNull();
  expect(screen.getByTestId(Handles.searchEmpty)).toBeVisible();
  edit('another');
  fireEvent.click(screen.getByTestId(Handles.tabSpaces));
  await app.settle();
  expect(people).toHaveBeenCalledTimes(3);
}, 30_000);

test('a denied people lookup leaves the game visible without announcing another miss or saving the query', async () => {
  await using app = await searchApp();
  await app.open();
  const input = publicSearch();
  fireEvent.input(input, { target: { value: 'zz_nobody' } });
  expect(screen.getByTestId(Handles.searchLoading)).toBeVisible();
  expect(screen.queryByTestId(Handles.searchEmpty)).toBeNull();
  await app.settle();
  expect(screen.getByTestId(Handles.searchEmpty)).toHaveTextContent(
    'No games or people found'
  );

  const announcements: string[] = [];
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement)
          announcements.push(node.dataset['testid'] ?? '');
      }
    }
  });
  observer.observe(resultsFor(input), { childList: true, subtree: true });
  try {
    app.denyNextLookup();
    fireEvent.input(input, { target: { value: 'chess' } });
    expect(screen.getByTestId(Handles.searchLoading)).toBeVisible();
    await app.settle();
    expect(screen.getByTestId(Handles.searchDenied)).toHaveTextContent(
      'People search is unavailable right now.'
    );
    expect(screen.getByTestId('game-found-chess')).toBeVisible();
    expect(screen.queryByTestId(Handles.searchEmpty)).toBeNull();
    expect(announcements).toContain(Handles.searchDenied);
    expect(announcements).not.toContain(Handles.searchEmpty);
  } finally {
    observer.disconnect();
  }

  fireEvent.input(input, { target: { value: '' } });
  expect(screen.queryByTestId(Handles.searchDenied)).toBeNull();
  expect(screen.queryByTestId('game-found')).toBeNull();
  expect(screen.queryByRole('button', { name: 'chess' })).toBeNull();
  expect(screen.getByText('zz_nobody')).toBeVisible();
}, 30_000);

test('a blank Explore offers lookup, discovery sections, and recent queries', async () => {
  await using app = await searchApp();
  await app.open();
  const input = publicSearch();
  expect(input).toHaveValue('');
  expect(screen.getAllByRole('searchbox')).toHaveLength(1);
  expect(await screen.findByTestId('browse-games', {}, loading)).toBeVisible();
  expect(screen.queryByTestId('open-personal-history')).toBeNull();
  expect(screen.queryByText('People you may know')).toBeNull();
  expect(screen.queryByText('Friend requests')).toBeNull();
  expect(app.history.get()).toBe('/search');
  const query = '  PuZ  ';
  fireEvent.input(input, { target: { value: query } });
  expect(screen.getAllByTestId(/^game-found-/).length).toBeGreaterThan(1);
  expect(screen.getByTestId('game-found-chess')).toBeVisible();
  expect(screen.getByTestId('game-found-numberlink')).toBeVisible();
  expect(screen.queryByTestId('browse-games')).toBeNull();
  expect(publicSearch()).toHaveValue(query);
  await app.settle();
  expect(app.sent('PuZ')).toBe(true);
  fireEvent.input(input, { target: { value: '' } });
  expect(screen.queryByTestId('game-found')).toBeNull();
  expect(await screen.findByTestId('browse-games', {}, loading)).toBeVisible();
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
