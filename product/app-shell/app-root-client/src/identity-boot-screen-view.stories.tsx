import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { IdentityBootScreenView } from './identity-boot-screen-view';

const withViewport = createJSXDecorator((Story) => (
  <ExampleContext subject="launch">
    <Story />
  </ExampleContext>
));

const meta = {
  id: 'screens-shell-identity-boot',
  title: 'Screens/Shell/Account loading',
  component: IdentityBootScreenView,
  tags: ['autodocs'],
  decorators: [withViewport],
  parameters: { appRouter: true },
  args: { status: 'pending', onReload: fn(), onReportBug: fn() },
} satisfies Meta<typeof IdentityBootScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Session status until the account binds. */
export const Pending: Story = {};

/**
 * Binding outlived its deadline: never a hang. What happened, that nothing
 * saved is lost, Reload app, and a way to send feedback.
 */
export const Stuck: Story = {
  args: { status: 'stuck' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Reload app' })
    ).toBeVisible();
    const report = canvas.getByRole('button', { name: 'Send feedback' });
    await userEvent.click(report);
    await expect(args.onReportBug).toHaveBeenCalledOnce();
  },
};
