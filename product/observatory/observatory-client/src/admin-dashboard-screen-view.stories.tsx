import type { ReportRow } from '@product/friends-shared/report-queue-query';
import { createSignal } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  AdminDashboardScreenView,
  type AdminDashboardScreenViewProps,
  type ReportQueueRead,
  ReportQueueView,
  type ReportReview,
} from './admin-dashboard-screen-view';
import { tallyOnlineNow } from './live-labels';
import { ONLINE_NOW } from './online-now.example';

const OPEN_REPORTS: readonly ReportRow[] = [
  {
    id: '0b7f6c1e-52c4-4d5e-9a57-0c7a8f1d2e31',
    review_key: 'version-3',
    reason: 'content',
    target_kind: 'space',
    subject_id: 'f9877d2a-66f8-4c80-8021-000000000021',
    target_id: 'c41a7d0e-9a1b-4b62-8c2f-6f0d3a5e7b90',
    evidence: 'Friday night no rules room',
    detail: 'The space name is rude about another player.',
  },
  {
    id: '6e2d9a40-1f3b-4c7d-8e55-2b9c4d6f8a12',
    review_key: 'version-1',
    reason: 'harassment',
    target_kind: 'profile',
    subject_id: 'f9877d2a-66f8-4c80-8021-000000000034',
    target_id: 'f9877d2a-66f8-4c80-8021-000000000034',
    evidence: 'you_cant_beat_me_loser',
    detail: null,
  },
];

const onRefresh = fn(async () => undefined).mockName('onRefresh');
const onConfirm = fn(async () => undefined).mockName('onConfirm');

function ExampleQueue(props: { read: ReportQueueRead }) {
  const [review, setReview] = createSignal<ReportReview | null>(null);
  return (
    <ReportQueueView
      read={props.read}
      review={review()}
      onRefresh={onRefresh}
      onReview={setReview}
      onConfirm={onConfirm}
      onCancel={() => setReview(null)}
    />
  );
}

function withReports(
  read: ReportQueueRead = { state: 'ready', reports: [] },
  tools: 'all' | 'observatory' = 'all'
) {
  return (args: AdminDashboardScreenViewProps) => (
    <AdminDashboardScreenView
      denial={args.denial}
      online={args.online}
      onObservatory={args.onObservatory}
      onPuzzles={tools === 'all' ? args.onPuzzles : undefined}
      onSignOut={args.onSignOut}
      reports={<ExampleQueue read={read} />}
    />
  );
}

const renderOpenReports = withReports({
  state: 'ready',
  reports: OPEN_REPORTS,
});

const meta = {
  id: 'screens-admin-dashboard',
  title: 'Screens/Admin/Dashboard',
  component: AdminDashboardScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['denial', 'reports', 'online'] },
  },
  args: {
    online: { state: 'ready', tally: tallyOnlineNow(ONLINE_NOW) },
    onObservatory: fn().mockName('onObservatory'),
    onPuzzles: fn().mockName('onPuzzles'),
    onSignOut: fn().mockName('onSignOut'),
  },
  render: (args) => withReports()(args),
} satisfies Meta<typeof AdminDashboardScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * An administrator's dashboard with nothing waiting: "No open reports"
 * leads, then the User Observatory with how many are online now, the
 * header.
 */
export const Dashboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reports = await canvas.findByText('No open reports');
    await expect(reports).toBeVisible();
    const online = await canvas.findByText(/^8 people online now/);
    await expect(online).toBeVisible();
  },
};

/** The queue and permitted tools fit together before a report is chosen. */
export const OpenReports: Story = {
  render: (args) => renderOpenReports(args),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('2 open reports')).toBeVisible();
    await expect(canvas.getByText('Review next')).toBeVisible();
    await expect(canvas.queryByText('Clear space name')).toBeNull();
    await expect(canvas.getByText('Puzzle catalogues')).toBeVisible();
  },
};

/** A keyboard selection reveals only the chosen report. */
export const ReviewingReport: Story = {
  render: (args) => renderOpenReports(args),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    (await page.findByRole('button', { name: 'All reports' })).focus();
    await userEvent.keyboard('{Enter}');
    (await page.findByRole('button', { name: /^Review report 2/ })).focus();
    await userEvent.keyboard('{Enter}');
    await expect(await page.findByText('you_cant_beat_me_loser')).toBeVisible();
    await expect(page.getByText('Reset username and avatar')).toBeVisible();
    await expect(page.queryByText('Clear space name')).toBeNull();
  },
};

/** A decision still needs confirmation for this account. */
export const ConfirmingDecision: Story = {
  render: (args) => renderOpenReports(args),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByText('Review next'));
    await userEvent.click(await page.findByText('Clear space name'));
    const dialog = await page.findByRole('dialog', {
      name: 'Clear space name',
    });
    await expect(dialog).toHaveTextContent('This closes the report');
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** The reports are still being read: the status row says so in place. */
export const ReportsLoading: Story = {
  render: (args) => withReports({ state: 'loading' })(args),
};

/**
 * The reports could not be read: a retry replaces them, so text from an
 * earlier read never lingers; the tools stay usable.
 */
export const ReportsFailed: Story = {
  render: (args) => withReports({ state: 'failed' })(args),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const failed = await canvas.findByText('Reports could not be loaded');
    await expect(failed).toBeVisible();
  },
};

/**
 * An administrator who may only open the User Observatory: the other tools
 * and the empty Game content group are left out, and the count of who is
 * online is still on its way.
 */
export const LimitedTools: Story = {
  args: { online: { state: 'loading' } },
  render: (args) => withReports(undefined, 'observatory')(args),
};

/** A signed-in person who is not an administrator: the denial replaces it. */
export const Denied: Story = {
  args: {
    denial: {
      subject: 'permission',
      title: 'This page is for our team',
      body: 'Everything else in the app is still open to you.',
      dataSet: { testid: 'administration-denied', reason: 'not_granted' },
    },
  },
};
