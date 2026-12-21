import { Handles } from '@libs/test-ids-shared-ts/handles';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  AVERY,
  type ExampleSpace,
  GAME_NIGHT,
  JORDAN,
  MORGAN,
  MY_SPACE,
  seedFriends,
  seedOpenSession,
  seedPeople,
  seedSpace,
} from '@libs/app-root-client-ts/app-people.example';
import { spacesApp } from './space-app-story.example';
import { SpaceDetailScreen } from './space-detail-screen';

const LOADED = { timeout: 15_000 };

const HOSTED: ExampleSpace = { ...MY_SPACE, guests: [JORDAN, MORGAN] };
const JOINED: ExampleSpace = { ...GAME_NIGHT, guests: [MORGAN, AVERY] };

function inSpace(space: ExampleSpace, roomAnswers = true) {
  return spacesApp({
    path: `/space/${space.id}`,
    data: [
      seedPeople,
      seedFriends(JORDAN, MORGAN),
      seedSpace(space),
      seedOpenSession(space),
    ],
    rooms: roomAnswers ? [{ space }] : [],
  });
}

const meta = {
  id: 'screens-app-space',
  title: 'Screens/App/Space',
  component: SpaceDetailScreen,
  parameters: { liveAudio: true },
  render: inSpace(HOSTED),
} satisfies Meta<typeof SpaceDetailScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The host's own space, open and ready for a game to be picked. */
export const HostPicksAGame: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId(
        Handles.spaceActive,
        undefined,
        LOADED
      )
    ).toBeVisible();
  },
};

/** The space keeps its own frame while its room is still being reached. */
export const OpeningTheRoom: Story = {
  render: inSpace(JOINED, false),
};

/** The host opens Settings to rename, share or end the space. */
export const Settings: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.spaceSettings, undefined, LOADED)
    );
  },
};

/** The people in the space, with the ways to add more. */
export const People: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId(Handles.spaceMembersButton, undefined, LOADED)
    );
  },
};
