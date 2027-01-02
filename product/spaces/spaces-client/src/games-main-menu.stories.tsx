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
  const open = { ...space, playing: game.id, screen: 'puzzle-library' };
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

/** A guest asks to return to modes and is told the host leads. */
export const HostLeadsBackToModes: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole(
      'button',
      { name: 'Back to modes' },
      LOADED
    );
    await userEvent.click(target);
    const told = within(canvasElement.ownerDocument.body);
    const shown = await told.findByTestId(Handles.spaceHostLeads);
    await expect(shown).toBeVisible();
  },
};

/** A guest tries to open another screen and is told the host leads. */
export const HostLeadsTheScreen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByRole(
      'button',
      { name: 'Create puzzles' },
      LOADED
    );
    await userEvent.click(target);
    const told = within(canvasElement.ownerDocument.body);
    const shown = await told.findByTestId(Handles.spaceHostLeads);
    await expect(shown).toBeVisible();
  },
};

/** Offline, a mode this device never downloaded says so and offers the way back. */
export const ModeNotDownloaded: Story = {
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
