import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { LocalDatabaseBootErrorScreenView } from './boot-error-screen-view';

const meta = {
  id: 'screens-shell-local-database-boot-error',
  title: 'Screens/Shell/Local database boot error',
  component: LocalDatabaseBootErrorScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    kind: 'failed',
    message: 'SQLITE_CANTOPEN: unable to open database file',
    onReload: fn(),
    onReset: fn(async () => undefined),
    onReportBug: fn(),
  },
} satisfies Meta<typeof LocalDatabaseBootErrorScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

async function askToReset(canvasElement: HTMLElement): Promise<void> {
  const canvas = within(canvasElement);
  const lastResort = await canvas.findByRole('button', {
    name: 'Reloading didn’t help?',
  });
  await userEvent.click(lastResort);
  const reset = await canvas.findByRole('button', {
    name: 'Reset data on this device',
  });
  await userEvent.click(reset);
}

/**
 * The open failed outright: what happened in plain words, Reload app as the
 * one next step, and the last resort and the error message each behind a
 * disclosure.
 */
export const Failed: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Reload app' })
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Reset data on this device' })
    ).toBeNull();
  },
};

export const Full: Story = {
  args: { kind: 'full', message: 'QuotaExceededError' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Free up space/)).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Reloading didn’t help?' })
    ).toBeNull();
  },
};

/** The open hung past the watchdog, as after a stale-worker update. */
export const Stuck: Story = { args: { kind: 'stuck' } };

/** Another tab holds the saved data: close it and reload. */
export const OpenInAnotherTab: Story = { args: { kind: 'otherTab' } };

/** The last resort is opened: what a reset costs, then the reset itself. */
export const LastResortOpen: Story = {
  args: { kind: 'otherTab' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const lastResort = await canvas.findByRole('button', {
      name: 'Reloading didn’t help?',
    });
    await userEvent.click(lastResort);
    const reset = await canvas.findByRole('button', {
      name: 'Reset data on this device',
    });
    await waitFor(() => expect(reset).toBeVisible());
  },
};

/** The open error's own message, for whoever helps, behind Error details. */
export const ErrorDetailsOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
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

/** A long open error wraps and scrolls inside the disclosed details. */
export const LongMessage: Story = {
  args: {
    message: `OPFS SyncAccessHandle could not be created: NoModificationAllowedError ${'— the file is locked by another context; '.repeat(6)}`,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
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

/** The way forward runs the recovery the kind calls for. */
export const ResetAndReload: Story = {
  args: { kind: 'otherTab' },
  play: async ({ args, canvasElement }) => {
    await askToReset(canvasElement);
    await expect(args.onReset).not.toHaveBeenCalled();
    const confirm = await within(canvasElement.ownerDocument.body).findByRole(
      'button',
      { name: 'Reset and reload' }
    );
    await userEvent.click(confirm);
    await expect(args.onReset).toHaveBeenCalledOnce();
  },
};

/** The destructive choice names the local work at risk before it can run. */
export const ResetConfirmation: Story = {
  args: { kind: 'otherTab' },
  play: ({ canvasElement }) => askToReset(canvasElement),
};

/** An app that cannot start still lets a person report the bug. */
export const ReportBug: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const report = await canvas.findByRole('button', { name: 'Send feedback' });
    await userEvent.click(report);
    await expect(args.onReportBug).toHaveBeenCalledOnce();
  },
};

/** A failed open also lets the person reset this device's data after confirmation. */
export const FailedResetAndReload: Story = {
  args: { kind: 'failed' },
  play: async ({ args, canvasElement }) => {
    await askToReset(canvasElement);
    await expect(args.onReset).not.toHaveBeenCalled();
    const confirm = await within(canvasElement.ownerDocument.body).findByRole(
      'button',
      { name: 'Reset and reload' }
    );
    await userEvent.click(confirm);
    await expect(args.onReset).toHaveBeenCalledOnce();
  },
};

/** Cancelling the last resort preserves local progress and leaves reload available. */
export const CancelReset: Story = {
  play: async ({ args, canvasElement }) => {
    await askToReset(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const cancel = await page.findByRole('button', { name: 'Cancel' });
    await userEvent.click(cancel);
    await waitFor(() =>
      expect(
        page.queryByRole('button', { name: 'Reset and reload' })
      ).toBeNull()
    );
    await expect(args.onReset).not.toHaveBeenCalled();
    await expect(
      page.getByRole('button', { name: 'Reload app' })
    ).toBeEnabled();
  },
};

/** A storage error offers a retry within the original confirmation. */
export const ResetRefused: Story = {
  args: {
    onReset: fn(async () => {
      throw new Error('Local storage is still busy');
    }),
  },
  play: async ({ args, canvasElement }) => {
    await askToReset(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const reset = await page.findByRole('button', { name: 'Reset and reload' });
    await userEvent.click(reset);
    const failure = await page.findByText(
      'Couldn’t reset the data on this device'
    );
    await expect(failure).toBeVisible();
    const dialog = await page.findByRole('dialog', {
      name: 'Reset data on this device?',
    });
    await expect(dialog).toHaveTextContent(
      'Changes that have not synced and progress saved only on this device will be permanently lost.'
    );
    await expect(
      within(dialog).getByRole('button', { name: 'Reset and reload' })
    ).toBeEnabled();
    await expect(
      within(dialog).getByRole('button', { name: 'Cancel' })
    ).toBeEnabled();
    await expect(args.onReset).toHaveBeenCalledOnce();
  },
};
