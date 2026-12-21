import { GameScreenShown, GameSelected } from '@libs/spaces-shared-ts/games';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { AppHost } from './app-host';
import { AVERY, JORDAN, MORGAN } from './app-people.example';
import {
  type ExampleSpace,
  GAME_NIGHT,
  MY_SPACE,
  seedFriends,
  seedOpenSession,
  seedPeople,
  seedSpace,
} from './app-seeds.example';
import { AppStory, type AppStoryProps } from './app-story.example';

const LOADED = { timeout: 15_000 };

const HOSTED: ExampleSpace = { ...MY_SPACE, guests: [JORDAN, MORGAN] };
const JOINED: ExampleSpace = { ...GAME_NIGHT, guests: [MORGAN, AVERY] };

function inSpace(
  space: ExampleSpace,
  events: NonNullable<AppStoryProps['rooms']>[number]['events'] = []
): Pick<AppStoryProps, 'path' | 'data' | 'rooms'> {
  return {
    path: `/space/${space.id}`,
    data: [
      seedPeople,
      seedFriends(JORDAN, MORGAN),
      seedSpace(space),
      seedOpenSession(space),
    ],
    rooms: [{ space, events }],
  };
}

const CHESS_VS_BOT = [
  GameSelected({ game: 'chess' }),
  GameScreenShown({ screen: 'vs-bot' }),
];

const meta = {
  id: 'screens-app-space',
  title: 'Screens/App/Space',
  component: AppHost,
  render: (args) => <AppStory scene={args} />,
  parameters: { liveAudio: true },
  args: { withSession: true, ...inSpace(HOSTED) },
} satisfies Meta<AppStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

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
  args: { ...inSpace(JOINED), rooms: [] },
};

/** Before a bot game, the host picks which kind of chess to play. */
export const ChoosingTheMode: Story = {
  args: inSpace(HOSTED, CHESS_VS_BOT),
};

/** A guest who wants another screen is told the host leads. */
export const GuestFollowsTheHost: Story = {
  args: inSpace(JOINED, [GameSelected({ game: 'chess' })]),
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
