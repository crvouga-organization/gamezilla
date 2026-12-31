import { expect, test } from 'bun:test';
import { GAME_CLIENT_DEFINITIONS } from '@product/game-plugins-client/game-plugins.client';
import { loadGamePluginsAcrossTurns } from '@product/game-plugins-client/load-game-plugins-across-turns';
import {
  GAME_DEFINITIONS,
  PLAYABLE_GAME_DEFINITIONS,
} from '@product/game-plugins-shared/game-plugins';
import { loadSharedGame } from '@product/game-plugins-shared/loaded-game-plugins';
import { modulesForHost } from '../src/wall-game-release';

test('each game module loads on its own turn and matches the registries', async () => {
  const source = await Bun.file(
    new URL('../src/load-game-plugins-across-turns.ts', import.meta.url)
  ).text();
  expect(source.includes("from '@product/chess-root-client/")).toBe(false);
  expect(source.includes('@product/chess-game-shared/')).toBe(false);
  expect(
    source.includes("import('@product/chess-root-client/chess-game-client')")
  ).toBe(true);
  let turns = 0;
  const loaded = await loadGamePluginsAcrossTurns(async () => {
    turns += 1;
  });
  expect(turns).toBeGreaterThanOrEqual(10);
  expect(loaded.definitions.map((game) => game.id)).toEqual(
    GAME_DEFINITIONS.map((game) => game.id)
  );
  expect(loaded.clients.map((client) => client.id)).toEqual(
    GAME_CLIENT_DEFINITIONS.map((client) => client.id)
  );
  expect(loaded.turnGames.games.map((game) => game.rules.id)).toEqual(
    PLAYABLE_GAME_DEFINITIONS.map((game) => game.id)
  );
});

test('a failed screen keeps its rules and leaves the other game available', async () => {
  const broken = async () => {
    throw new Error('unavailable');
  };
  const chess = { family: 'chess', rules: loadSharedGame.chess, ui: broken };
  const other = {
    family: 'connect-four',
    rules: loadSharedGame.connectFour,
    ui: () => import('@product/connect-four-client/connect-four-game-client'),
  };
  const selected = new Map([['connect-four', broken]]);
  const partial = await loadGamePluginsAcrossTurns(
    async () => {},
    [chess, other],
    Promise.resolve(selected)
  );
  expect(partial.unavailable).toEqual(['chess']);
  expect(partial.turnGames.byId('chess').id).toBe('chess');
  expect(partial.clients.map((client) => client.id)).toEqual(['connect-four']);
  const restored = await loadGamePluginsAcrossTurns(
    async () => {},
    [chess, other],
    Promise.resolve(
      new Map([
        ['chess', () => import('@product/chess-root-client/chess-game-client')],
      ])
    )
  );
  expect(restored.clients.map((client) => client.id)).toEqual([
    'chess',
    'connect-four',
  ]);
  expect(restored.unavailable).toEqual([]);
  const badRules = await loadGamePluginsAcrossTurns(async () => {}, [
    { ...chess, rules: broken },
    other,
  ]);
  expect(badRules.definitions.map((game) => game.id)).toEqual(['connect-four']);
});

test('selection is limited to a matching host and immutable same-origin scripts', async () => {
  const host = new URL('https://example.test/assets/loader-12345678.js');
  const integrity = 'sha256-' + 'a'.repeat(43) + '=';
  const info = {
    host: host.pathname.slice(1),
    ui: [{ family: 'chess', file: 'assets/board-12345678.js', integrity }],
  };
  const load = async (href: string) => href;
  expect(await modulesForHost(host, info, load).get('chess')?.()).toBe(
    'https://example.test/assets/board-12345678.js'
  );
  expect(modulesForHost(host, { ...info, host: 'other' }, load).size).toBe(0);
  for (const file of [
    'https://evil.test/file.js',
    'assets/../index.js',
    'assets/script.js',
  ])
    expect(
      modulesForHost(
        host,
        { ...info, ui: [{ family: 'chess', file, integrity }] },
        load
      ).size
    ).toBe(0);
});
