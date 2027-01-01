import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import {
  preloadSpaceEntry,
  SPACE_SCREEN,
} from '@product/spaces-client/space-screen-module';
import { cleanup, render } from '@solidjs/testing-library';

afterEach(cleanup);

const PHONE = { width: 390, height: 844 };

test('preloadSpaceEntry warms the space screen with its inline game art', async () => {
  await preloadSpaceEntry();
  expect(SPACE_SCREEN.peek()).toBeDefined();

  const { container } = render(() => (
    <TaskContext scope="content" viewport={PHONE}>
      <GamePicture game={games.chess} />
    </TaskContext>
  ));
  expect(
    container.querySelector('[data-component="GameTile"] svg[data-art]')
  ).not.toBeNull();
}, 15_000);

test('preloadSpaceEntry is safe to call again', async () => {
  await preloadSpaceEntry();
  await preloadSpaceEntry();
  expect(SPACE_SCREEN.peek()).toBeDefined();
}, 15_000);
