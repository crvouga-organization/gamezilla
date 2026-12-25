import { mock } from 'bun:test';

const counts = {
  gamePlugins: 0,
  appSubs: 0,
  turnGames: 0,
};

await mock.module('@libs/games-shared-ts/game-plugins', () => {
  counts.gamePlugins += 1;
  return { GAME_DEFINITIONS: [] };
});

await mock.module('@libs/runtime-shared-ts/app-subs', () => {
  counts.appSubs += 1;
  return { APP: {}, APP_SUBS: [] };
});

await mock.module('@libs/game-catalog-shared-ts/turn-games', () => {
  counts.turnGames += 1;
  return { TURN_GAMES: { games: [] } };
});

await import('@apps/product-api-ts/product-server');
const afterImport = { ...counts };

await import('@libs/games-shared-ts/game-plugins');
await import('@libs/runtime-shared-ts/app-subs');
await import('@libs/game-catalog-shared-ts/turn-games');

process.stdout.write(
  `${JSON.stringify({ afterImport, afterTouch: { ...counts } })}\n`
);
