import { afterEach, expect, test } from 'bun:test';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePicture } from '@product/collab-ui-client/game-picture';
import {
  DEFAULT_STYLE_KEY,
  loadedAvatarStyle,
} from '@product/profile-shared/dicebear-styles';
import {
  preloadSpaceEntry,
  SPACE_SCREEN,
} from '@product/spaces-client/space-screen-module';
import { cleanup, render } from '@solidjs/testing-library';

afterEach(cleanup);

const PHONE = { width: 390, height: 844 };

test('preloadSpaceEntry warms the space screen, game art and avatars', async () => {
  await preloadSpaceEntry();
  expect(SPACE_SCREEN.peek()).toBeDefined();
  expect(loadedAvatarStyle(DEFAULT_STYLE_KEY)).toBeDefined();

  const { container } = render(() => (
    <TaskContext scope="content" viewport={PHONE}>
      <GamePicture game="first" />
    </TaskContext>
  ));
  expect(container.querySelector('[data-component="GameTile"]')).not.toBeNull();
}, 15_000);

test('preloadSpaceEntry is safe to call again', async () => {
  await preloadSpaceEntry();
  await preloadSpaceEntry();
  expect(SPACE_SCREEN.peek()).toBeDefined();
}, 15_000);
