import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  autoScreenshot,
  fullScreenshots,
  markedUpScreenshots,
  sampleAnnotations,
} from './bug-report-form.example';
import { BugReportSurfaceView } from './bug-report-surface';
import {
  InteractiveFeedbackStudio,
  withAppBehind,
} from './bug-report-surface.example';

const meta = {
  id: 'product-bug-report-surface',
  title: 'Organisms/Feedback/BugReportSurface',
  component: BugReportSurfaceView,
  tags: ['autodocs', 'viewport-responsive'],
  decorators: [withAppBehind],
  parameters: { appRouter: true },
  args: {
    visible: true,
    description: '',
    screenshots: autoScreenshot,
    attachments: [],
    adding: 0,
    phase: 'draft',
    notice: null,
    waiting: 0,
    onDescribe: fn(),
    onSelectCategory: fn(),
    onPickElements: fn(),
    onRemoveAnnotation: fn(),
    onCaptureScreen: fn(),
    onAnnotateScreenshot: fn(),
    onRetryWaiting: fn(),
    onAddFiles: fn(),
    onRemoveScreenshot: fn(),
    onRemoveAttachment: fn(),
    onSend: fn(),
    onDiscard: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof BugReportSurfaceView>;
export default meta;
type Story = StoryObj<typeof meta>;

const described = 'The board froze after I castled, and my clock kept running.';

/** Just opened, by a three-finger tap or by choosing Send feedback: a sheet on a phone, a dialog on a wider screen. */
export const Opened: Story = {};

/** Described, with every screenshot a bug report carries, ready to send. */
export const ReadyToSend: Story = {
  args: { description: described, screenshots: fullScreenshots },
};

/** Pinned elements, category pill, and marked-up screenshot ready for the factory. */
export const PinnedAndMarkedUp: Story = {
  args: {
    description:
      '#1: Clipped behind safe-area bar on iPhone\n#2: Label wraps awkwardly at narrow widths',
    category: 'ui',
    annotations: sampleAnnotations,
    screenshots: markedUpScreenshots,
  },
};

/** Live interactive studio: pinpoint elements on the screen behind the sheet or mark up screenshots. */
export const InteractiveStudio: Story = {
  render: () => <InteractiveFeedbackStudio />,
};

/** Live element picker overlay active on top of the app screen. */
export const ElementPickerActive: Story = {
  render: () => <InteractiveFeedbackStudio initialPicking />,
};

/** Full-screen screenshot markup studio with arrows, pen, boxes, highlighter, and blur redaction. */
export const MarkupStudioActive: Story = {
  render: () => <InteractiveFeedbackStudio initialAnnotating />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const toolbar = await page.findByRole('toolbar', {
      name: 'Annotation tools',
    });
    const buttons = within(toolbar);
    const tools = buttons.getAllByTestId(/^annotator-tool-/);
    await expect(tools).toHaveLength(5);
    const bounds = toolbar.getBoundingClientRect();
    if (bounds.width >= 320 && bounds.width < 600) {
      const rows = new Set(
        tools.map((tool) => tool.getBoundingClientRect().top)
      );
      await expect(rows.size).toBe(1);
      for (const button of buttons.getAllByRole('button')) {
        const box = button.getBoundingClientRect();
        await expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(
          44
        );
        await expect(box.left).toBeGreaterThanOrEqual(bounds.left);
        await expect(box.right).toBeLessThanOrEqual(bounds.right);
      }
    }
  },
};

/** Sending without a description is refused in place. */
export const DescriptionNeeded: Story = { args: { notice: 'describe' } };

/** The team has it; Done puts the bug report away. */
export const Sent: Story = { args: { phase: 'done', notice: 'sent' } };

/** Sent while offline: kept on the device until it can be sent. */
export const KeptWhileOffline: Story = {
  args: { phase: 'done', notice: 'offline', waiting: 1 },
};

/** The close button puts the bug report away and keeps what was written. */
export const Close: Story = {
  args: { description: described },
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const close = await page.findByTestId('bug-report-close');
    await userEvent.click(close);
    await expect(args.onClose).toHaveBeenCalled();
  },
};
