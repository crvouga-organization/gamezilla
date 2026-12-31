import { withChessBoardContext } from '@product/chess-root-client/chess-board-story.example';
import { StoryGameCatalog } from '@product/game-menu-client/game-menu-catalog.example';
import {
  createJSXDecorator,
  type Loader,
  type Preview,
} from 'storybook-solidjs-vite';
import { gameIds } from './game-registry';

export const argTypesEnhancers = [
  ({ argTypes, parameters }) => {
    const gameId = argTypes['gameId'];
    if (!parameters['catalogLesson'] || !gameId) return argTypes;
    return {
      ...argTypes,
      gameId: { ...gameId, options: gameIds },
    };
  },
] as const satisfies Readonly<NonNullable<Preview['argTypesEnhancers']>>;

export const loaders = [
  async ({ parameters }) => {
    if (!parameters['catalogLesson']) return {};
    const { GAME_CLIENT_DEFINITIONS } = await import('./game-plugins.client');
    return { catalogGames: new StoryGameCatalog(GAME_CLIENT_DEFINITIONS) };
  },
] as const satisfies readonly Loader[];

export const decorators = [
  createJSXDecorator((Story, context) =>
    context.parameters['catalogLesson'] ? (
      withChessBoardContext(Story, context)
    ) : (
      <Story />
    )
  ),
] as const;
