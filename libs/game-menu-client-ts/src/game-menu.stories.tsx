import { CLIENT_CONFIG_SUB } from '@libs/app-config-shared-ts/sub';
import { EXAMPLE_ACCOUNT_ID } from '@libs/app-root-client-ts/app-session.example';
import { AppStory } from '@libs/app-root-client-ts/app-story.example';
import { AUTH_SUB } from '@libs/auth-shared-ts/sub';
import { BILLING_SUB } from '@libs/billing-shared-ts/sub';
import { FRIENDS_SUB } from '@libs/friends-shared-ts/sub';
import { createGameSessionSub } from '@libs/game-session-sub-shared-ts/sub';
import { PERMISSIONS_SUB } from '@libs/permissions-shared-ts/sub';
import { PROFILE_CLIENT } from '@libs/profile-client-ts/sub-client';
import { PROFILE_SUB } from '@libs/profile-shared-ts/sub';
import { seedPeople } from '@libs/spaces-client-ts/example-people.example';
import { exampleRoomTransport } from '@libs/spaces-client-ts/example-room.example';
import {
  MY_SPACE,
  seedOpenSession,
  seedSpace,
} from '@libs/spaces-client-ts/example-spaces.example';
import { createSpacesClient } from '@libs/spaces-client-ts/sub-client';
import { SPACES_SUB } from '@libs/spaces-shared-ts/sub';
import { composeSubs } from '@libs/sub-shared-ts/compose';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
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
  parameters: { catalogLesson: true, liveAudio: true },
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
      canvas.getByRole('button', { name: /Find rated match/ })
    ).toBeVisible();
  },
};
