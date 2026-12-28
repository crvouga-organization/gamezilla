import { Handles } from '@product/test-ids-shared/handles';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { seedPeople } from './example-people.example';
import { MY_SPACE, seedOpenSession, seedSpace } from './example-spaces.example';
import { ReturnToSpace } from './return-to-space';
import { spacesApp } from './space-app-story.example';

const meta = {
  id: 'screens-app-return-to-space',
  title: 'Screens/App/Return to space',
  component: ReturnToSpace,
  parameters: { liveAudio: true, appViewport: true },
  args: { spaceId: MY_SPACE.id },
} satisfies Meta<typeof ReturnToSpace>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Elsewhere in the app, a bar leads back to the space that is still open. */
export const OnTheProfile: Story = {
  render: () =>
    spacesApp({
      path: '/profile',
      synced: [seedPeople, seedSpace(MY_SPACE), seedOpenSession(MY_SPACE)],
      running: [MY_SPACE],
    })(),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const shown = await canvas.findByTestId(
      Handles.spaceMiniplayerOpen(args.spaceId),
      undefined,
      {
        timeout: 15_000,
      }
    );
    await expect(shown).toBeVisible();
  },
};
