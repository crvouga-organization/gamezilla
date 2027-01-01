import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { CrashScreenView } from './crash-screen-view';

const meta = {
  id: 'screens-shell-crash',
  title: 'Screens/Shell/Crash',
  component: CrashScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true, appFrame: false },
  args: {
    recovery: 'retry',
    message:
      'useAuthModals: AuthModalsProvider missing — wrap with AppProviders',
    copying: false,
    onTryAgain: fn(),
    onGoToSpaces: fn(),
    onReload: fn(),
    onCopy: fn(),
    onReportBug: fn(),
  },
} satisfies Meta<typeof CrashScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

async function openMoreHelp(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  const help = await canvas.findByRole('button', { name: 'More help' });
  await userEvent.click(help);
  const copy = await canvas.findByRole('button', { name: 'Copy error' });
  await waitFor(() => expect(copy).toBeVisible());
}

/** A screen crashed before telemetry answered: recovery first, no reference. */
export const Crashed: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const retry = await canvas.findByRole('button', { name: 'Try again' });
    await expect(
      canvas.queryByRole('button', { name: 'Reload app' })
    ).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: 'Copy error' })
    ).toBeNull();
    await expect(
      canvas.getByRole('button', { name: 'More help' })
    ).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(retry);
    await expect(args.onTryAgain).toHaveBeenCalledOnce();
    await expect(args.onReload).not.toHaveBeenCalled();
  },
};

/** A failed route download needs a fresh document, once connectivity returns. */
export const ModuleDownloadFailed: Story = {
  args: {
    recovery: 'reload',
    message:
      'Failed to fetch dynamically imported module: /assets/space-BtVpUQ6M.js',
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('button', { name: 'Try again' })
    ).toBeNull();
    const reload = await canvas.findByRole('button', { name: 'Reload app' });
    await userEvent.click(reload);
    await expect(args.onReload).toHaveBeenCalledOnce();
    await expect(args.onTryAgain).not.toHaveBeenCalled();
  },
};

/** A reported crash can be inspected and copied using the keyboard. */
export const WithReference: Story = {
  args: { reference: '4bf92f3577b34da6a3ce929d0e0e4736' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const help = await canvas.findByRole('button', { name: 'More help' });
    await expect(canvas.queryByText(/^Reference:/)).toBeNull();
    help.focus();
    await userEvent.keyboard('{Enter}');
    const reference = await canvas.findByText(`Reference: ${args.reference}`);
    await waitFor(() => expect(reference).toBeVisible());
    await expect(canvas.queryByText(args.message)).toBeNull();
    await userEvent.tab();
    await expect(
      canvas.getByRole('button', { name: 'Reload app' })
    ).toHaveFocus();
    await userEvent.tab();
    await expect(
      canvas.getByRole('button', { name: 'Copy error' })
    ).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onCopy).toHaveBeenCalledOnce();
    await expect(args.onReload).not.toHaveBeenCalled();
  },
};

/** The clipboard write is in flight; Copy error is disabled meanwhile. */
export const Copying: Story = {
  args: { copying: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openMoreHelp(canvasElement);
    const copy = canvas.getByRole('button', { name: 'Copy error' });
    await expect(copy).toBeDisabled();
    await expect(copy).toHaveAttribute('aria-busy', 'true');
    await expect(
      canvas.getByRole('button', { name: 'Try again' })
    ).toBeEnabled();
  },
};

/** A long message wraps and scrolls inside the disclosed details. */
export const LongMessageDetails: Story = {
  args: {
    message: `TypeError: Cannot read properties of undefined (reading 'board') ${'while rendering the puzzle feed after a sync rebase; '.repeat(12)}`,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openMoreHelp(canvasElement);
    const disclosure = await canvas.findByRole('button', {
      name: 'Error details',
    });
    await userEvent.click(disclosure);
    const details = await canvas.findByRole('region', {
      name: 'Error message',
    });
    await waitFor(() => expect(details).toBeVisible());
  },
};

/** A crash is reported from the crash screen itself. */
export const ReportBug: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const report = await canvas.findByRole('button', { name: 'Send feedback' });
    await userEvent.click(report);
    await expect(args.onReportBug).toHaveBeenCalledOnce();
  },
};

export const ReloadFailed: Story = {
  args: { recovery: 'reload', updateState: 'failed' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Couldn’t reload the app/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Go to Spaces' }));
    await expect(args.onGoToSpaces).toHaveBeenCalledOnce();
  },
};
