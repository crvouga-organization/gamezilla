import { mock } from 'bun:test';

const counts = {
  gamePlugins: 0,
  appSubs: 0,
  turnGames: 0,
};

await mock.module('@product/game-plugins-shared/game-plugins', () => {
  counts.gamePlugins += 1;
  return { GAME_DEFINITIONS: [] };
});

await mock.module('@product/app-shell-shared/app-subs', () => {
  counts.appSubs += 1;
  return { APP: {}, APP_SUBS: [] };
});

await mock.module('@product/game-catalog-shared/turn-games', () => {
  counts.turnGames += 1;
  return { TURN_GAMES: { games: [] } };
});

await import('@apps/api/product-server');
const afterImport = { ...counts };

await import('@product/game-plugins-shared/game-plugins');
await import('@product/app-shell-shared/app-subs');
await import('@product/game-catalog-shared/turn-games');

process.stdout.write(
  `${JSON.stringify({ afterImport, afterTouch: { ...counts } })}\n`
);
