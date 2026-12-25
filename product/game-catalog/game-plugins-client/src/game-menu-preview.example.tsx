import { withChessBoardContext } from '@product/chess-root-client/chess-board-story.example';
import { StoryGameCatalog } from '@product/game-menu-client/game-menu-catalog.example';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import {
  createJSXDecorator,
  type Loader,
  type Preview,
} from 'storybook-solidjs-vite';

export const argTypesEnhancers: Preview['argTypesEnhancers'] = [
  ({ argTypes, parameters }) => {
    const gameId = argTypes['gameId'];
    if (!parameters['catalogLesson'] || !gameId) return argTypes;
    return {
      ...argTypes,
      gameId: { ...gameId, options: GAME_DEFINITIONS.map((game) => game.id) },
    };
  },
];

export const loaders: Loader[] = [
  async ({ parameters }) => {
    if (!parameters['catalogLesson']) return {};
    const { GAME_CLIENT_DEFINITIONS } = await import('./game-plugins.client');
    return { catalogGames: new StoryGameCatalog(GAME_CLIENT_DEFINITIONS) };
  },
];

export const decorators = [
  createJSXDecorator((Story, context) =>
    context.parameters['catalogLesson'] ? (
      withChessBoardContext(Story, context)
    ) : (
      <Story />
    )
  ),
];
