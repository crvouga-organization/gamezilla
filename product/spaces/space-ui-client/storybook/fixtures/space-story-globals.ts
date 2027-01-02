import { expect, within } from 'storybook/test';
import type {
  SpaceExampleGameKey,
  SpaceExamplePlayKey,
} from './space-example-games';
import {
  SPACE_STORY_VIEWPOINTS,
  type SpaceStoryViewpointId,
} from './space-story-viewpoint';

export const SPACE_STORY_GAMES = [
  'light-cycles',
  'chess',
  'hearts',
  'battleship',
  'word-tiles',
] as const;

export type SpaceStoryGame = (typeof SPACE_STORY_GAMES)[number];

export type SpaceStoryPlayGame = Exclude<SpaceStoryGame, 'chess'>;

export type SpaceMatrix = {
  readonly games: readonly SpaceStoryGame[];
  readonly viewpoints: readonly SpaceStoryViewpointId[];
};

export const SPACE_STORY_VIEWPOINT_MATRIX: SpaceMatrix = {
  games: SPACE_STORY_GAMES.slice(0, 1),
  viewpoints: SPACE_STORY_VIEWPOINTS,
};

export function spaceStoryGame(
  globals: Readonly<Record<string, unknown>>
): SpaceStoryGame {
  const value = globals['spaceGame'];
  return SPACE_STORY_GAMES.find((game) => game === value) ?? 'light-cycles';
}

export const SPACE_STORY_FIXTURE: Readonly<
  Record<SpaceStoryGame, SpaceExampleGameKey>
> = {
  'light-cycles': 'lightCycles',
  chess: 'chess',
  hearts: 'hearts',
  battleship: 'battleship',
  'word-tiles': 'wordTiles',
};

export const SPACE_STORY_PLAY_FIXTURE: Readonly<
  Record<SpaceStoryPlayGame, SpaceExamplePlayKey>
> = {
  'light-cycles': 'lightCycles',
  hearts: 'hearts',
  battleship: 'battleship',
  'word-tiles': 'wordTiles',
};

/** Stop and Leave space wait inside Space settings, never in the bar. */
export async function expectSpaceBarActions(
  canvasElement: HTMLElement
): Promise<void> {
  const bar = within(within(canvasElement).getByRole('banner'));
  for (const name of [
    /^People(?:, \d+)? in this space/,
    'Space settings',
    'Minimize space',
  ]) {
    const button = bar.getByRole('button', { name });
    await expect(button).toBeVisible();
    await expect(button).toBeEnabled();
  }
  await expect(
    bar.queryByRole('button', { name: /^(?:Stop|Leave) space$/ })
  ).toBeNull();
  await expect(bar.getAllByRole('button').at(-1)).toBe(
    bar.getByRole('button', { name: 'Minimize space' })
  );
}
