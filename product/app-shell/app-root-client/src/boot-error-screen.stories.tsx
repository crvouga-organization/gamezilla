import { LoggerProvider } from '@platform/logger-client/solid';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BOOT_STUCK_MESSAGE } from './boot-error-message';
import { LocalDatabaseBootErrorScreen } from './boot-error-screen';

const meta = {
  id: 'screens-app-saved-data-stuck',
  title: 'Screens/App/Saved data stuck',
  component: LocalDatabaseBootErrorScreen,
  parameters: { appRouter: true, appFrame: false },
  args: { error: new Error(BOOT_STUCK_MESSAGE) },
  render: (args) => (
    <LoggerProvider value={createNoopLogger()}>
      <LocalDatabaseBootErrorScreen error={args.error} />
    </LoggerProvider>
  ),
} satisfies Meta<typeof LocalDatabaseBootErrorScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Saved data did not open in time: the app says so and offers a reload. */
export const DidNotOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reload = await canvas.findByRole('button', { name: 'Reload app' });
    await expect(reload).toBeVisible();
  },
};
