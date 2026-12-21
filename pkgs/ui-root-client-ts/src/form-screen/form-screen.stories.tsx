import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import Example from './form-screen.example';
import { FormScreen } from './index';

const meta = {
  id: 'templates-form-editor',
  title: 'Templates/FormScreen',
  component: FormScreen,
  tags: ['autodocs'],
} satisfies Meta;
export default meta;

export const States: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <Example />,
};

export const RejectedSave: StoryObj = {
  render: () => <Example />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('textbox', { name: /Display name/ });
    const reject = canvas.getByRole('button', { name: 'Preview a save error' });
    await userEvent.click(reject);
    await userEvent.clear(field);
    await userEvent.type(field, 'Morgan{Enter}');
    const error = await canvas.findByRole('alert');
    await expect(error).toHaveTextContent('Try again');
    await expect(field).toHaveValue('Morgan');
  },
};
