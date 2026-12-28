import { expect, test } from 'bun:test';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import * as stories from '../src/game-home-how-to-play.stories';

test('every game and variant has one first lesson selected by ID', () => {
  const ids = Object.entries(stories)
    .filter(([key]) => key.endsWith('FirstLesson'))
    .map(([, story]) => story.args?.gameId);
  expect(ids.sort()).toEqual(Object.values(games).sort());
});

test('the first lesson title and room identify the same game', () => {
  for (const [key, story] of Object.entries(stories)) {
    if (!key.endsWith('FirstLesson') || !('name' in story)) continue;
    expect(story.parameters).toMatchObject({
      storyRoute: { spaceTitle: story.name?.replace(/ first lesson$/, '') },
    });
  }
  expect(stories.Game7FirstLesson).toMatchObject({
    name: 'Four-Player Quoridor first lesson',
    args: { gameId: 'quoridor-four' },
  });
});
