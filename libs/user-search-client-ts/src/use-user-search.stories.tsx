import { withSignedOutVisitor } from '@libs/permissions-client-ts/permissions-story.example';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { UserSearchDenied } from './use-user-search';

const meta = {
  id: 'screens-search-people-denied',
  title: 'Screens/Search/People search denied',
  component: UserSearchDenied,
  tags: ['autodocs'],
  decorators: [withSignedOutVisitor],
  parameters: { appRouter: true },
} satisfies Meta<typeof UserSearchDenied>;
export default meta;

/** A guest adding people to a space: signing in is the way to search for them. */
export const SignedOut: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText('Sign in to search for people')
    ).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Sign in' })).toBeVisible();
  },
};
