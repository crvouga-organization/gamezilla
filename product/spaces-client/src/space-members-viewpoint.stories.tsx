import { SPACE_STORY_VIEWPOINT_MATRIX } from '@platform/space-ui-client/testing/examples/space-story-globals';
import { spaceStoryViewpointOf } from '@platform/space-ui-client/testing/examples/space-story-viewpoint';
import { expect, fn, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PeopleExample } from './space-management.example';
import { SpaceMemberRosterView } from './space-member-roster-view';
import { storyViewerMembers } from './space-screen-chrome-story.example';

const meta = {
  id: 'screens-spaces-members-viewpoint',
  title: 'Screens/Space/Manage/People by viewpoint',
  component: SpaceMemberRosterView,
  tags: ['autodocs'],
  parameters: { appRouter: true, controls: { exclude: ['members'] } },
  args: { onClose: fn(), onShare: fn(), onRemove: fn(), members: [] },
  render: (args, { globals }) => {
    const viewpoint = spaceStoryViewpointOf(globals);
    return (
      <PeopleExample
        participants={args.participants}
        onShare={args.onShare}
        onRemove={args.onRemove}
        onClose={args.onClose}
        settings={args.settings}
        onRename={args.onRename}
        guest={viewpoint.seat === 'guest'}
        presenceOnly={viewpoint.readOnly}
        members={storyViewerMembers(viewpoint)}
      />
    );
  },
} satisfies Meta<Parameters<typeof PeopleExample>[0]>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Who is here from the toolbar's viewpoint: the host may remove people,
 * but not from a device that follows another; a guest never may.
 */
export const Viewpoint: Story = {
  parameters: {
    spaceMatrix: SPACE_STORY_VIEWPOINT_MATRIX,
  },
  play: async ({ canvasElement, globals }) => {
    const viewpoint = spaceStoryViewpointOf(globals);
    const dialog = within(
      await within(canvasElement.ownerDocument.body).findByRole('dialog')
    );
    const removes = dialog.queryAllByRole('button', { name: /^Remove/ });
    const manages = viewpoint.can.managePeople && !viewpoint.readOnly;
    await expect(removes.length > 0).toBe(manages);
  },
};
