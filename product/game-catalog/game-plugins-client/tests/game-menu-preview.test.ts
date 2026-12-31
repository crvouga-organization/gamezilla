import { expect, expectTypeOf, test } from 'bun:test';
import {
  StoryGameCatalog,
  storyGame,
} from '@product/game-menu-client/game-menu-catalog.example';
import type { Decorator, Loader, Preview } from 'storybook-solidjs-vite';
import type {
  argTypesEnhancers,
  decorators,
  loaders,
} from '../src/game-menu-preview.example';
import { GAME_CLIENT_DEFINITIONS } from '../src/game-plugins.client';
import { gameIds } from '../src/game-registry';

type Hooks<T> = readonly [T, ...T[]];
type ArgTypesEnhancer = NonNullable<Preview['argTypesEnhancers']>[number];

test('the lesson preview supplies the Storybook hooks and the menu catalog for every selectable game', () => {
  expectTypeOf<typeof argTypesEnhancers>().toExtend<Hooks<ArgTypesEnhancer>>();
  expectTypeOf<typeof decorators>().toExtend<Hooks<Decorator>>();
  expectTypeOf<typeof loaders>().toExtend<Hooks<Loader>>();
  type Loaded = Awaited<ReturnType<(typeof loaders)[0]>>;
  expectTypeOf<
    NonNullable<Loaded['catalogGames']>
  >().toEqualTypeOf<StoryGameCatalog>();
  const loaded = {
    catalogGames: new StoryGameCatalog(GAME_CLIENT_DEFINITIONS),
  } satisfies Loaded;
  expect(gameIds.length).toBeGreaterThan(0);
  for (const id of gameIds) {
    expect(storyGame(loaded, { id }).id).toBe(id);
  }
});
