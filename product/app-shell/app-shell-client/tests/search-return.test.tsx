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

async function searchApp() {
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
      await screen.findByTestId('browse-games', {}, loading);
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
const myGames = () =>
  screen.getByRole('button', { name: 'My games and stats' });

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

async function openHistory() {
  const open = myGames();
  open.focus();
  fireEvent.click(open);
  const field = await screen.findByRole(
    'searchbox',
    { name: 'Search my games' },
    loading
  );
  expect(field).toHaveValue('');
  expect(screen.getAllByRole('searchbox')).toHaveLength(1);
  expect(resultsFor(field).scrollTop).toBe(0);
  expect(
    screen.getByRole('heading', { name: 'My games and stats' })
  ).toHaveFocus();
  return field;
}

async function backToSearch() {
  const back = screen.getByRole('button', { name: 'Back to search' });
  back.focus();
  fireEvent.click(back);
  await screen.findByRole('searchbox', { name: 'Search games and people' });
  expect(screen.queryByTestId('personal-search')).toBeNull();
  expect(myGames()).toHaveFocus();
}

test('Back to search restores the typed query and games without sharing private filters', async () => {
  await using app = await searchApp();
  await app.open();
  const query = '  PuZ  ';
  fireEvent.input(publicSearch(), { target: { value: query } });
  expect(screen.getAllByTestId(/^game-found-/).length).toBeGreaterThan(1);
  scrollResults(publicSearch(), 80);
  const field = await openHistory();
  fireEvent.input(field, { target: { value: 'private result' } });
  await app.settle();
  expect(field).toHaveValue('private result');
  expect(app.history.get()).toBe('/search');
  expect(app.sent('PuZ')).toBe(false);
  expect(app.sent('private result')).toBe(false);
  await backToSearch();
  expect(publicSearch()).toHaveValue(query);
  expect(resultsFor(publicSearch()).scrollTop).toBe(80);
  expect(screen.getByTestId('game-found-chess')).toBeVisible();
  expect(screen.getByTestId('game-found-numberlink')).toBeVisible();
  await app.settle();
  expect(app.sent('PuZ')).toBe(true);
  expect(app.sent('private result')).toBe(false);
  expect(app.history.get()).toBe('/search');
  fireEvent.input(publicSearch(), { target: { value: '' } });
  expect(await screen.findByText('PuZ')).toBeVisible();
  expect(screen.queryByText('private result')).toBeNull();
}, 30_000);

test('Back to search restores the chosen mode and scroll position independently of history', async () => {
  await using app = await searchApp();
  await app.open();
  fireEvent.click(screen.getByRole('radio', { name: 'Puzzles' }));
  const games = screen.getAllByTestId(/^browse-game-/).length;
  expect(games).toBeGreaterThan(1);
  scrollResults(publicSearch(), 120);
  const field = await openHistory();
  scrollResults(field, 64);
  await backToSearch();
  expect(screen.getByRole('radio', { name: 'Puzzles' })).toBeChecked();
  expect(screen.getAllByTestId(/^browse-game-/)).toHaveLength(games);
  expect(screen.getByTestId('browse-game-word-tiles')).toHaveTextContent(
    'Puzzle'
  );
  expect(screen.getByTestId('browse-game-sokoban')).toBeVisible();
  expect(screen.queryByTestId('browse-game-pong')).toBeNull();
  expect(resultsFor(publicSearch()).scrollTop).toBe(120);
}, 30_000);

test('account changes discard drafts and keep recent searches with their owner', async () => {
  await using app = await searchApp();
  await app.open();
  fireEvent.input(publicSearch(), { target: { value: 'puzzles' } });
  await app.settle();
  scrollResults(publicSearch(), 120);
  const field = await openHistory();
  fireEvent.input(field, { target: { value: 'private result' } });
  await app.changeAccount();
  await screen.findByTestId('browse-games');
  expect(publicSearch()).toHaveValue('');
  expect(screen.queryByTestId('personal-search')).toBeNull();
  expect(resultsFor(publicSearch()).scrollTop).toBe(0);
  expect(app.sent('private result')).toBe(false);
  expect(screen.queryByText('puzzles')).toBeNull();
  await app.changeAccount(EXAMPLE_ACCOUNT_ID);
  expect(await screen.findByText('puzzles')).toBeVisible();
  expect(publicSearch()).toHaveValue('');
}, 30_000);
