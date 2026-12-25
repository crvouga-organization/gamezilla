import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import Example from './collection-screen.example';
import { CollectionScreen } from './index';

const meta = {
  id: 'templates-search-and-collections',
  title: 'Templates/CollectionScreen',
  component: CollectionScreen,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};

export const NoMatches: StoryObj = {
  render: () => <Example />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const search = canvas.getByRole('textbox', { name: 'Find people' });
    await userEvent.type(search, 'unlisted');
    await expect(canvas.getByText('No people found')).toBeVisible();
    await expect(search).toHaveFocus();
    await expect(canvas.queryByText('Alex')).toBeNull();
  },
};
