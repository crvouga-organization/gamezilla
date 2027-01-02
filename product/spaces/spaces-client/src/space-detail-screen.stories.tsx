import { capabilityIdsMap } from '@product/spaces-shared/capability';
import type { SpaceModeDefinition } from '@product/spaces-shared/space-mode';
import { Handles } from '@product/test-ids-shared/handles';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { seedFriends } from './example-friendships.example';
import { AVERY, JORDAN, MORGAN, seedPeople } from './example-people.example';
import {
  type ExampleSpace,
  GAME_NIGHT,
  MY_SPACE,
  seedOpenSession,
  seedSpace,
} from './example-spaces.example';
import { spacesApp } from './space-app-story.example';
import { SpaceDetailScreen } from './space-detail-screen';
import { GameAreaExample } from './space-story-game-area.example';
import { LAUNCHER_GAMES } from './spaces-story.example';

const LOADED = { timeout: 15_000 };

const HOSTED: ExampleSpace = { ...MY_SPACE, guests: [JORDAN, MORGAN] };
const JOINED: ExampleSpace = { ...GAME_NIGHT, guests: [MORGAN, AVERY] };

const STORY_MODES: readonly SpaceModeDefinition[] = [
  {
    id: 'vs-bot',
    order: 30,
    group: 'play',
    subject: 'automation',
    label: () => 'Play a bot',
    requiredCapabilities: ['vs-bot'],
    Render: (props) => <GameAreaExample title={props.game.title} />,
  },
  {
    id: 'vs-human',
    order: 20,
    group: 'play',
    subject: 'friends',
    label: () => 'Play with friends',
    requiredCapabilities: ['vs-human'],
    Render: (props) => <GameAreaExample title={props.game.title} />,
  },
  {
    id: 'puzzle-library',
    order: 40,
    group: 'puzzles',
    subject: 'archive',
    label: () => 'Puzzle Packs',
    requiredCapabilities: ['puzzle-packs'],
    Render: (props) => <GameAreaExample title={props.game.title} />,
  },
];

function inSpace(space: ExampleSpace, roomAnswers = true) {
  return spacesApp({
    path: `/space/${space.id}`,
    synced: [
      seedPeople,
      seedFriends(JORDAN, MORGAN),
      seedSpace(space),
      seedOpenSession(space),
    ],
    running: roomAnswers ? [space] : [],
    games: LAUNCHER_GAMES.map((game) => ({
      id: game.id,
      title: game.title,
      family: game.family ?? game.id,
      players: game.players ?? 1,
      bots: game.bots,
      actions: game.actions ?? [],
      capabilities: capabilityIdsMap(
        (game.actions ?? []).map((action) => action.kind)
      ),
      modes: STORY_MODES,
    })),
  });
}

const meta = {
  id: 'screens-app-space',
  title: 'Screens/App/Space',
  component: SpaceDetailScreen,
  parameters: { liveAudio: true, appViewport: true },
  render: () => inSpace(HOSTED)(),
} satisfies Meta<typeof SpaceDetailScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The host's own space, open and ready for a mode to be picked. */
export const HostPicksAMode: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByTestId(
      Handles.spaceActive,
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
    const mode = await canvas.findByTestId(
      Handles.spaceMode('vs-bot'),
      undefined,
      LOADED
    );
    await expect(mode).toBeVisible();
    await expect(mode).toBeEnabled();
    await expect(mode).not.toHaveAttribute('aria-disabled', 'true');
  },
};

/** The space keeps its own frame while its room is still being reached. */
export const OpeningTheRoom: Story = {
  render: () => inSpace(JOINED, false)(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByTestId(
      Handles.spaceLoading,
      undefined,
      LOADED
    );
    await expect(shown).toBeVisible();
  },
};

async function openSpaceSheet(canvasElement: HTMLElement, button: string) {
  const canvas = within(canvasElement);
  await canvas.findByTestId(Handles.spaceMode('vs-bot'), undefined, LOADED);
  await userEvent.click(await canvas.findByTestId(button, undefined, LOADED));
  const shown = await within(document.body).findByRole(
    'dialog',
    undefined,
    LOADED
  );
  await waitFor(() => expect(shown).toBeVisible());
}

/** The host opens Settings to rename, share or end the space. */
export const Settings: Story = {
  play: ({ canvasElement }) =>
    openSpaceSheet(canvasElement, Handles.spaceSettings),
};

/** Settings opened on a second device: the take-over bar waits under the sheet. */
export const SettingsOnASecondDevice: Story = {
  render: () => inSpace({ ...HOSTED, controlledFrom: 'avery-laptop' })(),
  play: async (context) => {
    const page = within(document.body);
    await waitFor(async () => {
      const takeOver = page.getByTestId('space-use-this-device');
      await expect(takeOver).toBeEnabled();
      await expect(takeOver).toBeVisible();
    }, LOADED);
    await Settings.play?.(context);
    const notice = document.querySelector(
      '[data-component="SpaceSessionNotice"]'
    );
    if (notice !== null) await expect(notice).not.toBeVisible();
  },
};

/** The people in the space, with the ways to add more. */
export const People: Story = {
  play: ({ canvasElement }) =>
    openSpaceSheet(canvasElement, Handles.spaceMembersButton),
};
