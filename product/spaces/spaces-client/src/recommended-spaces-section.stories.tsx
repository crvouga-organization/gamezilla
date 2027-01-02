import { withShippedModeration } from '@product/moderation-client/moderation-story.example';
import { withSignedOutVisitor } from '@product/permissions-client/permissions-story.example';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { RecommendedSpacesView } from './recommended-spaces-section';
import { RECOMMENDED_SPACES } from './spaces-story.example';

const meta = {
  id: 'organisms-recommended-spaces',
  title: 'Organisms/Spaces/RecommendedSpaces',
  component: RecommendedSpacesView,
  tags: ['autodocs'],
  decorators: [withShippedModeration, withSignedOutVisitor],
  parameters: { appRouter: true, controls: { exclude: ['spaces'] } },
  args: { spaces: RECOMMENDED_SPACES, onHost: fn(), onJoinSpace: fn() },
} satisfies Meta<typeof RecommendedSpacesView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Spaces to find: each says why it is suggested (friends inside, a friend
 * hosts, nearby, active now), links to its host and has its own Join.
 */
export const Suggested: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Hearts on Thursdays')).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Join Hearts on Thursdays' })
    );
    await expect(args.onJoinSpace).toHaveBeenCalledTimes(1);
  },
};

/** Friends' spaces can be told apart from the rest. */
export const WithFriends: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('radio', { name: /^With friends/ })
    );
    await expect(await canvas.findByText('Hearts on Thursdays')).toBeVisible();
    await expect(canvas.queryByText('Open table')).toBeNull();
  },
};

/** Nobody has let strangers find their space. */
export const NothingToDiscover: Story = {
  args: { spaces: [] },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Nothing to discover yet')
    ).toBeVisible();
  },
};
