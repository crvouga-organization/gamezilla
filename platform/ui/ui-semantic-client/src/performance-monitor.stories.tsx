import { DismissibleBannerPortalProvider } from '@pkgs/ui-root-client-ts/dismissible-top-banner';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { createJSXDecorator } from 'storybook-solidjs-vite';
import { PerformanceMonitor } from './semantic-session';

const withBannerHost = createJSXDecorator((Story) => (
  <DismissibleBannerPortalProvider>
    <Story />
  </DismissibleBannerPortalProvider>
));
const EMPTY_PERF_SNAPSHOT = {
  fps: 0,
  slowFramePct: 0,
  longTaskCount: 0,
  maxLongTaskMs: 0,
  inpMs: null,
  inpTarget: null,
  longestScript: null,
  heapMb: null,
};

const SMOOTH = {
  ...EMPTY_PERF_SNAPSHOT,
  fps: 60,
  inpMs: 48,
  maxLongTaskMs: 0,
  heapMb: 84,
};

const JANKY = {
  ...EMPTY_PERF_SNAPSHOT,
  fps: 31,
  slowFramePct: 22,
  longTaskCount: 7,
  maxLongTaskMs: 184,
  inpMs: 312,
  inpTarget: 'button[data-testid="game-board-cell-e4"]',
  longestScript:
    'https://example.test/assets/a-very-long-chunk-name-for-the-chess-puzzle-engine-worker-bootstrap.js',
  heapMb: 212,
};

const meta = {
  id: 'screens-shell-performance-monitor',
  title: 'Organisms/Shell/PerformanceMonitor',
  component: PerformanceMonitor,
  tags: ['autodocs'],
  decorators: [withBannerHost],
  parameters: { appRouter: true, controls: { exclude: ['snap'] } },
  args: { visible: true, snap: SMOOTH, onHide: fn() },
} satisfies Meta<typeof PerformanceMonitor>;
export default meta;
type Story = StoryObj<typeof meta>;

function body(canvasElement: HTMLElement) {
  return within(canvasElement.ownerDocument.body);
}

async function expand(canvasElement: HTMLElement): Promise<void> {
  const toggle = await body(canvasElement).findByRole('button', {
    name: /^Performance monitor FPS .+ INP .+ maxLT .+$/,
  });
  await userEvent.click(toggle);
}

/** On and smooth: one compact line of FPS, INP and the longest task. */
export const Smooth: Story = {};

/** Just turned on: nothing sampled yet, so INP and the longest task read as dashes. */
export const BeforeFirstSample: Story = { args: { snap: EMPTY_PERF_SNAPSHOT } };

/** Janky: a low frame rate reads in the destructive tone. */
export const Janky: Story = { args: { snap: JANKY } };

/** Expanded: Hide stays above the slowest script and target, so it keeps its place when they appear. */
export const Expanded: Story = {
  args: { snap: JANKY },
  play: async ({ canvasElement }) => {
    await expand(canvasElement);
    const hide = await body(canvasElement).findByTestId('perf-hud-hide');
    await expect(hide).toBeVisible();
    const script = body(canvasElement).getByText(/worker-bootstrap/);
    await expect(hide.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      script.getBoundingClientRect().top
    );
  },
};

/** Hide turns the monitor off from the banner itself. */
export const Hide: Story = {
  play: async ({ args, canvasElement }) => {
    await expand(canvasElement);
    const hide = await body(canvasElement).findByTestId('perf-hud-hide');
    await userEvent.click(hide);
    await expect(args.onHide).toHaveBeenCalledOnce();
  },
};
