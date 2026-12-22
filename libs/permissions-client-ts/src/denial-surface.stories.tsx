import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { DenialSurface } from './denial-surface';
import { withSignedOutVisitor } from './permissions-story.example';

const meta = {
  id: 'screens-permissions-denied',
  title: 'Screens/Permissions/Denied',
  component: DenialSurface,
  tags: ['autodocs'],
  decorators: [withSignedOutVisitor],
  parameters: { appRouter: true, controls: { exclude: ['decision'] } },
  args: {
    decision: { allowed: false, reason: 'not_granted', policyVersion: 'story' },
  },
} satisfies Meta<typeof DenialSurface>;
export default meta;

/** Playing puzzles is turned off for this person: the page says it is not available, with the way back. */
export const NotAvailable: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText('Not available')
    ).toBeVisible();
  },
};
