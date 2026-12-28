import { CLIENT_CONFIG_SUB } from '@product/app-config-shared/sub';
import { composeSubs } from '@product/app-module-shared/compose';
import { EXAMPLE_ACCOUNT_ID } from '@product/app-root-client/app-session.example';
import { AppStory } from '@product/app-root-client/app-story.example';
import { AUTH_SUB } from '@product/auth-shared/sub';
import { BILLING_SUB } from '@product/billing-shared/sub';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { createGameSessionSub } from '@product/game-session-app-module-shared/sub';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { PERMISSIONS_SUB } from '@product/permissions-shared/sub';
import { PROFILE_CLIENT } from '@product/profile-client/sub-client';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { seedPeople } from '@product/spaces-client/example-people.example';
import { exampleRoomTransport } from '@product/spaces-client/example-room.example';
import {
  MY_SPACE,
  seedOpenSession,
  seedSpace,
} from '@product/spaces-client/example-spaces.example';
import { createSpacesClient } from '@product/spaces-client/sub-client';
import { SPACES_SUB } from '@product/spaces-shared/sub';
import { expect, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { GameMenu } from './game-menu';
import { type StoryGame, storyGame } from './game-menu-catalog.example';

const LOADED = { timeout: 15_000 };

const GAME_APP = composeSubs([
  AUTH_SUB,
  BILLING_SUB,
  PROFILE_SUB,
  CLIENT_CONFIG_SUB,
  SPACES_SUB,
  FRIENDS_SUB,
  PERMISSIONS_SUB,
  createGameSessionSub([]),
]);

function inSpace(game: StoryGame) {
  return () => (
    <AppStory
      path={`/space/${MY_SPACE.id}`}
      app={GAME_APP}
      subs={[
        PROFILE_CLIENT,
        createSpacesClient({ registry: { games: [], clients: [game] } }),
      ]}
      synced={[seedPeople, seedSpace(MY_SPACE), seedOpenSession(MY_SPACE)]}
      env={(env) => {
        void env.secureStorage.write(
          `space.game-browse.${EXAMPLE_ACCOUNT_ID}.${MY_SPACE.id}`,
          game.id
        );
        return { room: exampleRoomTransport([MY_SPACE], env) };
      }}
    />
  );
}

const meta = {
  id: 'screens-app-game-home',
  title: 'Screens/App/Game home',
  component: GameMenu,
  parameters: { catalogLesson: true, liveAudio: true, appViewport: true },
  render: (_args, context) =>
    inSpace(storyGame(context.loaded, { id: games.connectFour }))(),
} satisfies Meta<typeof GameMenu>;
export default meta;
type Story = StoryObj;

/** A game picked on this device opens on its home inside the space, with finding an opponent on offer. */
export const FindOpponent: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const offer = await canvas.findByTestId(
      'game-choice-multiplayer-offer',
      undefined,
      LOADED
    );
    await waitFor(() => expect(offer).toHaveAttribute('data-offer', 'seek'));
    await expect(
      canvas.getByRole('button', { name: /Find a match/ })
    ).toBeVisible();
  },
};
