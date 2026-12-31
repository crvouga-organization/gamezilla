import type { GameClientDefinition } from '@product/spaces-shared/game';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { seedFriends } from './example-friendships.example';
import { EXAMPLE_GAME, NOT_DOWNLOADED_GAME } from './example-games.example';
import { AVERY, JORDAN, MORGAN, seedPeople } from './example-people.example';
import {
  type ExampleSpace,
  GAME_NIGHT,
  MY_SPACE,
  seedOpenSession,
  seedSpace,
} from './example-spaces.example';
import { GamesMainMenu } from './games-main-menu';
import { spacesApp } from './space-app-story.example';

const LOADED = { timeout: 15_000 };

function playing(
  space: ExampleSpace,
  game: GameClientDefinition,
  offline = false
) {
  const open = { ...space, playing: game.id };
  return spacesApp({
    path: `/space/${open.id}`,
    synced: [
      seedPeople,
      seedFriends(JORDAN, MORGAN),
      seedSpace(open),
      seedOpenSession(open),
    ],
    running: [open],
    games: [game],
    offline,
  });
}

const asGuest = playing(
  { ...GAME_NIGHT, guests: [MORGAN, AVERY] },
  EXAMPLE_GAME
);

const meta = {
  id: 'screens-app-space-game-choice',
  title: 'Screens/App/Space game choice',
  component: GamesMainMenu,
  parameters: { liveAudio: true, appViewport: true },
  render: () => asGuest(),
} satisfies Meta<typeof GamesMainMenu>;
export default meta;
type Story = StoryObj<typeof GamesMainMenu>;

/** A guest asks for the list of games and is told the host picks. */
export const HostPicksTheGame: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole(
      'button',
      { name: 'Back to games' },
      LOADED
    );
    await userEvent.click(target);
    const told = within(canvasElement.ownerDocument.body);
    const shown = await told.findByText(
      'The host picks the game for this space.'
    );
    await expect(shown).toBeVisible();
  },
};

/** A guest tries to open another screen and is told the host leads. */
export const HostLeadsTheScreen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole(
      'button',
      { name: 'Puzzle Packs' },
      LOADED
    );
    await userEvent.click(target);
    const told = within(canvasElement.ownerDocument.body);
    const shown = await told.findByTestId(Handles.spaceHostLeads);
    await expect(shown).toBeVisible();
  },
};

/** Offline, a game this device never downloaded says so and offers the way back. */
export const GameNotDownloaded: Story = {
  render: () => playing(MY_SPACE, NOT_DOWNLOADED_GAME, true)(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByRole(
      'button',
      { name: 'Try again' },
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};
