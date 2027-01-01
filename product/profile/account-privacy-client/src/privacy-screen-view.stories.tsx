import { outlastLoadingDelay } from '@platform/ui-semantic-client/testing/examples';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import type { PrivacyActionAccess } from './privacy-action-access';
import { type DeletionReceipt, PrivacyScreenView } from './privacy-screen-view';
import type { AccountPrivacyRow } from './use-account-privacy';

const OWNER = '7b1e2c3d-0000-4000-8000-000000000001';

const NO_EXPORT: AccountPrivacyRow = {
  owner_id: OWNER,
  deletion_at: null,
  erase_by: null,
  erased_at: null,
  export_status: null,
  requested_at: null,
  ready_at: null,
  export_detail: null,
  export_summary: null,
  legal_purpose: null,
  legal_end_condition: null,
};

function row(patch: Partial<AccountPrivacyRow>): AccountPrivacyRow {
  return { ...NO_EXPORT, ...patch };
}

const PREPARING = row({
  export_status: 'Preparing',
  requested_at: '2026-11-02T09:30:00.000Z',
});

const READY = row({
  export_status: 'Ready',
  requested_at: '2026-11-01T09:30:00.000Z',
  ready_at: '2026-11-01T18:00:00.000Z',
  export_summary: 'Profile: avery\nFriends: 4',
  export_detail: '{"profile":{"username":"avery"}}',
});

const PROOF_REQUIRED = {
  subject: 'permission',
  title: 'Prove the account again to continue',
  body: 'To keep your data safe, export and deletion need a sign-in from the last 10 minutes. Sign in again, then try once more. Nothing has changed yet.',
  action: { label: 'Sign in', onPress: fn() },
  dataSet: { reason: 'requires_recent_proof' },
} as const;

const OFFLINE = {
  subject: 'permission',
  title: 'This choice needs a connection',
  body: 'Export and deletion only happen while you are online, so nothing is saved to send later. Reconnect, then try again.',
  dataSet: { reason: 'requires_connection' },
} as const;

const meta = {
  id: 'screens-privacy',
  title: 'Screens/Account/Privacy',
  component: PrivacyScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: {
      exclude: ['row', 'download', 'exportDenial', 'deletionDenial'],
    },
  },
  args: {
    task: 'export',
    onNavigate: fn(),
    status: 'ready',
    exportAccess: { kind: 'allowed' },
    deletionAccess: { kind: 'allowed' },
    row: NO_EXPORT,
    exportPhase: 'none',
    replacingExport: false,
    download: { kind: 'none' },
    deletionConfirming: false,
    deletionReceipt: null,
    onRequestExport: fn(async () => undefined),
    onReviewReplaceExport: fn(),
    onCancelReplaceExport: fn(),
    onReviewDelete: fn(),
    onCancelDelete: fn(),
    onConfirmDelete: fn(async () => undefined),
  },
} satisfies Meta<typeof PrivacyScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

function checkRestriction(
  task: 'download' | 'export' | 'delete',
  recovery: 'sign-in' | 'reconnect'
): NonNullable<Story['play']> {
  return async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const notice = await canvas.findByTestId(`privacy-${task}-denial`);
    await expect(notice).toBeVisible();
    await expect(canvas.queryByTestId('privacy-export-request')).toBeNull();
    await expect(canvas.queryByTestId('privacy-delete-review')).toBeNull();
    await expect(canvas.queryByTestId('privacy-export-summary')).toBeNull();
    if (recovery === 'sign-in') {
      await expect(
        within(notice).getByRole('button', { name: 'Sign in' })
      ).toBeEnabled();
    } else {
      await expect(notice).toHaveTextContent('nothing is saved to send later');
      await expect(within(notice).queryByRole('button')).toBeNull();
    }
    await expect(args.onRequestExport).not.toHaveBeenCalled();
    await expect(args.onReviewDelete).not.toHaveBeenCalled();
    await expect(args.onConfirmDelete).not.toHaveBeenCalled();
  };
}

/** The original Profile link offers two destinations without starting either task. */
export const PrivacyChoices: Story = {
  args: { task: 'privacy' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('privacy-open-export'));
    await expect(args.onNavigate).toHaveBeenCalledWith(
      '/profile/privacy?task=export'
    );
    await userEvent.click(await canvas.findByTestId('privacy-open-delete'));
    await expect(args.onNavigate).toHaveBeenCalledWith(
      '/profile/privacy?task=delete'
    );
    await expect(args.onRequestExport).not.toHaveBeenCalled();
    await expect(args.onConfirmDelete).not.toHaveBeenCalled();
  },
};

/** No export yet. The request is the only task on this page. */
export const NoExport: Story = {};

/** The privacy row is still being read; the export area waits. */
export const Loading: Story = { args: { status: 'loading', row: null } };

/** An export was asked for: it is being prepared, with its ready-by time; asking again steps back. */
export const Preparing: Story = {
  args: { row: PREPARING, exportPhase: 'preparing' },
};

/** The promised 24 hours passed: the export is late and can be asked again. */
export const Overdue: Story = {
  args: { row: PREPARING, exportPhase: 'overdue' },
};

/** The export failed; nothing partial is offered. */
export const ExportFailed: Story = {
  args: { row: row({ export_status: 'ExportFailed' }) },
};

/** Export requested: the button waits while the request is sent. */
export const RequestingExport: Story = {
  args: { onRequestExport: fn(() => Promise.withResolvers<void>().promise) },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('privacy-export-request'));
    outlastLoadingDelay(canvasElement);
    await expect(args.onRequestExport).toHaveBeenCalledOnce();
    await expect(
      await canvas.findByRole('button', { name: /Requesting/ })
    ).toBeVisible();
  },
};

/** The failed request keeps its explanation beside the only retry control. */
export const ExportRequestFailed: Story = {
  args: {
    onRequestExport: fn(async () => {
      throw new Error('fetch failed: 503');
    }),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('privacy-export-request'));
    await expect(
      await canvas.findByTestId('privacy-export-error')
    ).toHaveTextContent(
      "Couldn't request the export. Check your connection and try again."
    );
    await expect(
      canvas.getByRole('button', { name: 'Request data export' })
    ).toBeEnabled();
    await expect(
      within(canvasElement.ownerDocument.body).queryByTestId('toast-retry')
    ).toBeNull();
    await expect(args.onRequestExport).toHaveBeenCalledOnce();
  },
};

/** The export became ready but its files have not arrived on this device yet. */
export const ReadyAwaitingDownload: Story = {
  args: {
    row: READY,
    exportPhase: 'readyToReplace',
    download: { kind: 'arriving' },
  },
};

/** The export is ready: both downloads lead, each says what the file is and the day they stop; asking again is confirm-first. */
export const ReadyToDownload: Story = {
  args: {
    row: READY,
    exportPhase: 'readyToReplace',
    download: {
      kind: 'ready',
      summary: READY.export_summary ?? '',
      detail: READY.export_detail ?? '',
    },
  },
};

/** Asking again while one is ready: confirm replacing the ready export. */
export const ConfirmReplaceExport: Story = {
  args: { ...ReadyToDownload.args, replacingExport: true },
};

/** The ready export is past its 7-day window. */
export const Expired: Story = {
  args: {
    row: row({ ...READY, export_status: 'Expired' }),
    download: { kind: 'expired' },
  },
};

/** The ready export needs a recent sign-in before it can be downloaded. */
export const DownloadNeedsProof: Story = {
  play: checkRestriction('download', 'sign-in'),
  args: {
    row: READY,
    exportPhase: 'readyToReplace',
    download: {
      kind: 'denied',
      denial: {
        ...PROOF_REQUIRED,
        dataSet: {
          reason: PROOF_REQUIRED.dataSet.reason,
          testid: 'privacy-download-denial',
        },
      },
    },
  },
};

/** `/profile/privacy/export/:accountId` for another account's export. */
export const ExportOwnerDenied: Story = {
  args: { row: READY, download: { kind: 'ownerDenied' } },
};

/** Requesting the export was refused: it needs a recent sign-in. */
export const ExportNeedsProof: Story = {
  play: checkRestriction('export', 'sign-in'),
  args: {
    exportDenial: {
      ...PROOF_REQUIRED,
      dataSet: {
        reason: PROOF_REQUIRED.dataSet.reason,
        testid: 'privacy-export-denial',
      },
    },
  },
};

/** Requesting the export offline is refused: nothing queues to send later. */
export const ExportOffline: Story = {
  play: checkRestriction('export', 'reconnect'),
  args: {
    exportDenial: {
      ...OFFLINE,
      dataSet: {
        reason: OFFLINE.dataSet.reason,
        testid: 'privacy-export-denial',
      },
    },
  },
};

/** A legal preservation obligation is disclosed with its end condition. */
export const LegalObligation: Story = {
  args: {
    task: 'delete',
    row: row({
      legal_purpose: 'Tax audit for fiscal year 2025',
      legal_end_condition: 'until the audit closes or by 2027-06-30',
    }),
  },
};

/** Opening deletion from Account leaves confirmation closed. */
export const DeleteAccount: Story = {
  args: { task: 'delete', fromAccount: true },
};

/** Delete account opens a destructive, confirm-first dialog. */
export const ConfirmDeletion: Story = {
  args: { task: 'delete', deletionConfirming: true },
};

/** An unknown error leaves the deletion outcome unconfirmed. */
export const DeletionFailed: Story = {
  args: {
    task: 'delete',
    deletionConfirming: true,
    onConfirmDelete: fn(async () => {
      throw new Error('500 upstream unavailable');
    }),
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId('privacy-delete-confirm'));
    await expect(await body.findByRole('alert')).toHaveTextContent(
      'We couldn’t confirm deletion. Check your connection and review the status before trying again.'
    );
  },
};

/** Deletion was refused: it needs a recent sign-in. */
export const DeletionNeedsProof: Story = {
  play: checkRestriction('delete', 'sign-in'),
  args: {
    task: 'delete',
    deletionDenial: {
      ...PROOF_REQUIRED,
      dataSet: {
        reason: PROOF_REQUIRED.dataSet.reason,
        testid: 'privacy-delete-denial',
      },
    },
  },
};

/** Deletion offline is refused: nothing is deleted later by surprise. */
export const DeletionOffline: Story = {
  play: checkRestriction('delete', 'reconnect'),
  args: {
    task: 'delete',
    deletionDenial: {
      ...OFFLINE,
      dataSet: {
        reason: OFFLINE.dataSet.reason,
        testid: 'privacy-delete-denial',
      },
    },
  },
};

/** Deletion confirmed; the subscription's cancellation is still pending. */
export const DeletionConfirmed: Story = {
  args: {
    task: 'receipt',
    deletionReceipt: {
      eraseBy: '2026-12-02T12:00:00.000Z',
      cancellationComplete: false,
    },
  },
};

/** Deletion confirmed and the payment provider confirmed the cancellation. */
export const DeletionConfirmedCancellationComplete: Story = {
  args: {
    task: 'receipt',
    deletionReceipt: {
      eraseBy: '2026-12-02T12:00:00.000Z',
      cancellationComplete: true,
    },
  },
};

/** Pressing Delete account asks the container to review the deletion. */
export const ReviewDeletion: Story = {
  args: { task: 'delete' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('privacy-delete-review'));
    await expect(args.onReviewDelete).toHaveBeenCalledOnce();
  },
};

/** A past receipt can be opened separately from a later account's choices. */
export const ReceiptWithCurrentAccountActions: Story = {
  args: { ...DeletionConfirmed.args, task: 'privacy' },
};

/** A receipt from a previous account never conceals the current account's export. */
export const ExportWithPreviousReceipt: Story = {
  args: { ...ReadyToDownload.args, ...DeletionConfirmed.args, task: 'export' },
};

/** Receipt updates must not remount or prematurely dismiss the deletion confirmation. */
export const ConfirmThenReceipt: Story = {
  render: (args) => {
    const [confirming, setConfirming] = createSignal(false);
    const [receipt, setReceipt] = createSignal<DeletionReceipt | null>(null);
    const [access, setAccess] = createSignal<PrivacyActionAccess>({
      kind: 'allowed',
    });
    return (
      <PrivacyScreenView
        task="delete"
        onNavigate={args.onNavigate}
        status={args.status}
        row={args.row}
        exportPhase={args.exportPhase}
        exportDenial={args.exportDenial}
        replacingExport={args.replacingExport}
        download={args.download}
        deletionDenial={args.deletionDenial}
        onRequestExport={args.onRequestExport}
        onReviewReplaceExport={args.onReviewReplaceExport}
        onCancelReplaceExport={args.onCancelReplaceExport}
        exportAccess={access()}
        deletionAccess={access()}
        deletionConfirming={confirming()}
        deletionReceipt={receipt()}
        onReviewDelete={() => {
          args.onReviewDelete();
          setConfirming(true);
        }}
        onCancelDelete={() => {
          args.onCancelDelete();
          setConfirming(false);
        }}
        onConfirmDelete={async () => {
          await args.onConfirmDelete();
          setAccess({
            kind: 'denied',
            denial: {
              ...PROOF_REQUIRED,
              dataSet: { testid: 'privacy-current-access' },
            },
          });
          setReceipt({
            eraseBy: '2026-12-02T12:00:00.000Z',
            cancellationComplete: false,
          });
        }}
      />
    );
  },
};

/** The receipt remains readable after sign-out without prompting for proof. */
export const ReceiptWithUnavailableActions: Story = {
  args: {
    ...DeletionConfirmed.args,
    exportAccess: {
      kind: 'denied',
      denial: {
        subject: 'permission',
        title: 'Sign in to continue',
        action: { label: 'Sign in', onPress: fn() },
        dataSet: {
          testid: 'privacy-export-access',
          reason: 'requires_account',
        },
      },
    },
    deletionAccess: {
      kind: 'denied',
      denial: {
        subject: 'permission',
        title: 'Sign in to continue',
        action: { label: 'Sign in', onPress: fn() },
        dataSet: {
          testid: 'privacy-delete-access',
          reason: 'requires_account',
        },
      },
    },
  },
};

/** Current permission needs fresh proof, unlike the attempted-refusal stories above. */
export const AccessNeedsProof: Story = {
  args: {
    exportAccess: {
      kind: 'denied',
      denial: {
        ...PROOF_REQUIRED,
        dataSet: { testid: 'privacy-export-access' },
      },
    },
    deletionAccess: {
      kind: 'denied',
      denial: {
        ...PROOF_REQUIRED,
        dataSet: { testid: 'privacy-delete-access' },
      },
    },
  },
};

/** Current permission waits for connection; there is no invented reconnect callback. */
export const AccessOffline: Story = {
  args: {
    exportAccess: {
      kind: 'denied',
      denial: { ...OFFLINE, dataSet: { testid: 'privacy-export-access' } },
    },
    deletionAccess: {
      kind: 'denied',
      denial: { ...OFFLINE, dataSet: { testid: 'privacy-delete-access' } },
    },
  },
};

export const DeletionAccessNeedsProof: Story = {
  args: { ...AccessNeedsProof.args, task: 'delete' },
};

export const DeletionAccessOffline: Story = {
  args: { ...AccessOffline.args, task: 'delete' },
};

/** The confirmation was queued while online, before the connection failed. */
export const DeletionPending: Story = {
  args: { ...DeletionAccessOffline.args, deletionPending: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('privacy-delete-pending')
    ).toHaveTextContent('will retry automatically');
    await expect(canvas.queryByTestId('privacy-delete-access')).toBeNull();
    await expect(canvas.getByTestId('privacy-delete-review')).toBeDisabled();
    await expect(args.onConfirmDelete).not.toHaveBeenCalled();
  },
};

/** The server refused the request after its confirmation dialog was closed. */
export const DeletionRefused: Story = {
  args: {
    ...DeletionAccessNeedsProof.args,
    deletionFailure: 'Account deletion was refused. Nothing was deleted.',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('privacy-delete-failed')
    ).toBeVisible();
    await expect(canvas.getByTestId('privacy-delete-access')).toBeVisible();
    await expect(canvas.queryByTestId('privacy-delete-review')).toBeNull();
  },
};
