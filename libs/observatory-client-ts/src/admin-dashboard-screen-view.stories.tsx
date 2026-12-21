import type { ReportRow } from '@libs/friends-shared-ts/report-queue-query';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  AdminDashboardScreenView,
  type AdminDashboardScreenViewProps,
  ReportQueueView,
  type ReportQueueViewProps,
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

const REPORT_QUEUE: ReportQueueViewProps = {
  read: { state: 'ready', reports: [] },
  review: null,
  onRefresh: fn().mockName('onRefresh'),
  onReview: fn().mockName('onReview'),
  onConfirm: fn(() => Promise.resolve(undefined)).mockName('onConfirm'),
  onCancel: fn().mockName('onCancel'),
};

function withReports(
  overrides: Partial<ReportQueueViewProps>,
  tools: 'all' | 'observatory' = 'all'
) {
  const queue = { ...REPORT_QUEUE, ...overrides };
  return (args: AdminDashboardScreenViewProps) => (
    <AdminDashboardScreenView
      denial={args.denial}
      online={args.online}
      onObservatory={args.onObservatory}
      onPopulation={tools === 'all' ? args.onPopulation : undefined}
      onPuzzles={tools === 'all' ? args.onPuzzles : undefined}
      onSignOut={args.onSignOut}
      reports={
        <ReportQueueView
          read={queue.read}
          review={queue.review}
          onRefresh={queue.onRefresh}
          onReview={queue.onReview}
          onConfirm={queue.onConfirm}
          onCancel={queue.onCancel}
        />
      }
    />
  );
}

const OPEN: ReportQueueViewProps['read'] = {
  state: 'ready',
  reports: OPEN_REPORTS,
};

const renderNoReports = withReports({});
const renderOpenReports = withReports({ read: OPEN });
const renderConfirmingDecision = withReports({
  read: OPEN,
  review: {
    row: present(OPEN_REPORTS[0], 'OPEN_REPORTS[0]'),
    decision: 'remove',
  },
});
const renderReportsLoading = withReports({ read: { state: 'loading' } });
const renderReportsFailed = withReports({ read: { state: 'failed' } });
const renderLimitedTools = withReports({}, 'observatory');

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
    onPopulation: fn().mockName('onPopulation'),
    onPuzzles: fn().mockName('onPuzzles'),
    onSignOut: fn().mockName('onSignOut'),
  },
  render: renderNoReports,
} satisfies Meta<typeof AdminDashboardScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * An administrator's dashboard with nothing waiting: "No open reports"
 * leads, then the User Observatory with how many are online now, the
 * Synthetic Population and the puzzle catalogues, with Sign out in the
 * header.
 */
export const Dashboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reports = await canvas.findByText('No open reports');
    await expect(reports).toBeVisible();
    const online = await canvas.findByText(/^8 online now/);
    await expect(online).toBeVisible();
  },
};

/**
 * Reports are waiting: the count leads, then each report with what was
 * reported, why, and its decisions from mildest to strongest.
 */
export const OpenReports: Story = {
  render: renderOpenReports,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const reports = await canvas.findByText('2 open reports');
    await expect(reports).toBeVisible();
    const clear = await canvas.findByText('Clear space name');
    await userEvent.click(clear);
    await expect(REPORT_QUEUE.onReview).toHaveBeenCalledWith({
      row: OPEN_REPORTS[0],
      decision: 'remove',
    });
  },
};

/**
 * A decision was chosen: nothing changes until the confirmation, which
 * names the decision and what it does, is accepted.
 */
export const ConfirmingDecision: Story = {
  render: renderConfirmingDecision,
};

/** The reports are still being read: the status row says so in place. */
export const ReportsLoading: Story = {
  render: renderReportsLoading,
};

/**
 * The reports could not be read: a retry replaces them, so text from an
 * earlier read never lingers; the tools stay usable.
 */
export const ReportsFailed: Story = {
  render: renderReportsFailed,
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
  render: renderLimitedTools,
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
