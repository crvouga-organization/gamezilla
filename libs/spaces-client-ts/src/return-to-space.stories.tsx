import {
  MY_SPACE,
  seedOpenSession,
  seedPeople,
  seedSpace,
} from '@libs/app-root-client-ts/app-people.example';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ReturnToSpace } from './return-to-space';
import { spacesApp } from './space-app-story.example';

const meta = {
  id: 'screens-app-return-to-space',
  title: 'Screens/App/Return to space',
  component: ReturnToSpace,
  parameters: { liveAudio: true },
  args: { spaceId: MY_SPACE.id },
} satisfies Meta<typeof ReturnToSpace>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Elsewhere in the app, a bar leads back to the space that is still open. */
export const OnTheProfile: Story = {
  render: spacesApp({
    path: '/profile',
    data: [seedPeople, seedSpace(MY_SPACE), seedOpenSession(MY_SPACE)],
    rooms: [{ space: MY_SPACE }],
  }),
  play: async ({ canvasElement, args }) => {
    await expect(
      await within(canvasElement).findByTestId(
        Handles.spaceMiniplayerOpen(args.spaceId),
        undefined,
        { timeout: 15_000 }
      )
    ).toBeVisible();
  },
};
