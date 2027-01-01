import { expect, mock, test } from 'bun:test';
import {
  EXAMPLE_ACCOUNT_ID,
  exampleAuthClient,
  storeExampleSession,
} from '@product/app-root-client/app-session.example';
import { createClient } from '@product/app-root-client/create-client';
import { APP_SUB_CLIENTS } from '@product/app-shell-client/app-sub-clients';
import { APP } from '@product/app-shell-shared/app-subs';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { Handles } from '@product/test-ids-shared/handles';
import { memoryHistory } from '@solidjs/router';
import { fireEvent, render, screen } from '@solidjs/testing-library';
import { harnessClientEnv } from './harness-client-env';

const loading = { timeout: 10_000 };
const label = { name: 'My games and stats' };
const filter = () =>
  screen.findByRole('searchbox', { name: 'Search my games' }, loading);

async function profileApp() {
  const harness = await harnessClientEnv({ seed: 27 });
  const { env, session } = harness;
  const server = mock(env.server);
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
    server,
    history,
    settle,
    async openMatches() {
      await settle();
      fireEvent.click(
        await screen.findByTestId(Handles.tabProfile, {}, loading)
      );
      const matches = await screen.findByRole(
        'tab',
        { name: 'Matches' },
        loading
      );
      expect(screen.queryByRole('link', label)).toBeNull();
      fireEvent.click(matches);
      return screen.findByRole('link', label, loading);
    },
    async changeAccount(account = env.createId()) {
      await env.secureStorage.write('lastLocalAccountId', account);
      await settle();
      expect(env.secureStorage.getValue('lastLocalAccountId')).toBe(account);
    },
    async [Symbol.asyncDispose]() {
      view.unmount();
      await client.close();
      await harness.dispose();
    },
  };
}

test('Matches has one history link and Back restores focus to it', async () => {
  await using app = await profileApp();
  const link = await app.openMatches();
  expect(screen.getAllByRole('link', label)).toHaveLength(1);
  link.focus();
  fireEvent.click(link);
  await filter();
  expect(screen.getByRole('heading', label)).toHaveFocus();
  expect(screen.queryByRole('tab', { name: 'Matches' })).toBeNull();
  const picker = await screen.findByRole(
    'button',
    { name: /Game history/ },
    loading
  );
  picker.focus();
  fireEvent.click(picker);
  const games = screen.getAllByRole('option').map((item) => item.textContent);
  expect(games).toHaveLength(PLAYABLE_GAME_DEFINITIONS.length);
  for (const [index, game] of games.entries()) {
    if (index) fireEvent.click(picker);
    const option = screen.getAllByRole('option').at(index);
    if (!option || !game) throw new Error('Missing a named history option');
    fireEvent.click(option);
    await app.settle();
    expect(
      screen.getByText(`No recent ${game} games were added from spaces.`)
    ).toBeVisible();
    expect(picker).toHaveFocus();
  }
  for (const { id } of PLAYABLE_GAME_DEFINITIONS) {
    const sent = app.server.mock.calls.some(
      ([, init]) =>
        typeof init?.body === 'string' &&
        init.body.includes('finishedGameSessions') &&
        init.body.includes(`"gameId":"${id}"`)
    );
    expect(sent).toBe(true);
  }
  const back = screen.getByTestId(Handles.navBack);
  back.focus();
  fireEvent.click(back);
  expect(await screen.findByRole('link', label, loading)).toHaveFocus();
  expect(
    screen.getByRole('tab', { name: 'Matches', selected: true })
  ).toBeVisible();
  expect(screen.queryByTestId('personal-search')).toBeNull();
}, 30_000);

test('a private history filter stays local and is discarded on account change', async () => {
  await using app = await profileApp();
  fireEvent.click(await app.openMatches());
  const draft = 'private-game-72';
  fireEvent.input(await filter(), { target: { value: draft } });
  await app.settle();
  expect(await filter()).toHaveValue(draft);
  expect(app.history.get()).toBe('/profile/games');
  await app.changeAccount();
  expect(await filter()).toHaveValue('');
  await app.changeAccount(EXAMPLE_ACCOUNT_ID);
  expect(await filter()).toHaveValue('');
  for (const [input, init] of app.server.mock.calls) {
    const url =
      typeof input === 'string' || input instanceof URL
        ? String(input)
        : input.url;
    expect(url).not.toContain(draft);
    const body =
      init?.body ?? (input instanceof Request ? input.clone().body : null);
    expect(await new Response(body).text()).not.toContain(draft);
  }
}, 30_000);
