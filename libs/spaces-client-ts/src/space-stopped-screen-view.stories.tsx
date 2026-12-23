import { Handles } from '@libs/test-ids-shared-ts/handles';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { SpaceStoppedScreenView } from './space-stopped-screen-view';
import { LONG_NAME } from './spaces-story.example';

const meta = {
  id: 'screens-space-stopped',
  title: 'Screens/Space/Enter and leave/Space stopped',
  component: SpaceStoppedScreenView,
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: {
    title: 'Friday game night',
    hostName: 'avery',
    items: [],
    describe: ({ event }) => {
      if (event.kind === 'joined')
        return { text: 'jordan joined', event: 'arrived' };
      if (event.kind === 'game-chosen')
        return { text: 'avery chose Word Tiles', event: 'chose' };
      return { text: 'The space stopped', event: 'stopped' };
    },
    onBackToSpaces: fn(),
  },
} satisfies Meta<typeof SpaceStoppedScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The host stopped the space: what it was, who hosted it, and the way back. */
export const Stopped: Story = {};

/** The host's profile is not on this device: the title alone. */
export const UnknownHost: Story = {
  args: { title: 'avery’s space', hostName: '' },
};

/** Long names wrap while the notice stays centered in the stage. */
export const LongContent: Story = {
  args: {
    title:
      'The extremely long and very descriptive name of a space about board games',
    hostName: LONG_NAME.name,
  },
  play: async ({ canvasElement }) => {
    const title = await within(canvasElement).findByRole('heading', {
      level: 1,
    });
    const pane = title.closest('[data-space-row="stage"]');
    const content = title.closest(
      '[data-component="SpaceRecoveryState"]'
    )?.firstElementChild;
    if (!pane || !content)
      throw new Error('Missing stopped space stage or notice');
    const frame = pane.getBoundingClientRect();
    const notice = content.getBoundingClientRect();
    await expect(
      Math.abs(notice.left + notice.right - frame.left - frame.right)
    ).toBeLessThan(3);
    if (pane.scrollHeight <= pane.clientHeight) {
      await expect(
        Math.abs(notice.top + notice.bottom - frame.top - frame.bottom)
      ).toBeLessThan(3);
    }
  },
};

/** Back to Spaces leaves the stopped space. */
export const BackToSpaces: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId(Handles.spaceStoppedBack));
    await expect(args.onBackToSpaces).toHaveBeenCalled();
  },
};

/** What this device kept of the space: the game it was on and its activity. */
export const WithHistory: Story = {
  args: {
    lastGame: 'Word Tiles',
    items: [
      {
        id: '1:0',
        seq: 1,
        at: Date.UTC(2026, 11, 10, 6, 10),
        actorId: 'jordan',
        event: { kind: 'joined', personId: 'jordan' },
      },
      {
        id: '2:0',
        seq: 2,
        at: Date.UTC(2026, 11, 10, 6, 12),
        actorId: 'avery',
        event: { kind: 'game-chosen', game: 'Word Tiles' },
      },
      {
        id: '3:0',
        seq: 3,
        at: Date.UTC(2026, 11, 10, 6, 15),
        actorId: null,
        event: { kind: 'ended' },
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId(Handles.spaceStoppedLastGame)
    ).toHaveTextContent('It stopped while on Word Tiles');
    await expect(canvas.queryByTestId(Handles.spaceActivityList)).toBeNull();
    await userEvent.click(canvas.getByTestId(Handles.spaceActivityButton));
    const list = await within(canvasElement.ownerDocument.body).findByTestId(
      Handles.spaceActivityList
    );
    await waitFor(() =>
      expect(
        [...list.querySelectorAll('[data-component="TimelineEntry"]')].map(
          (row) => {
            const textOrEmpty = (value: string | null): string => value ?? '';
            return textOrEmpty(row.textContent);
          }
        )
      ).toEqual([
        expect.stringContaining('The space stopped'),
        expect.stringContaining('avery chose Word Tiles'),
        expect.stringContaining('jordan joined'),
      ])
    );
  },
};

/**
 * Activity kept on this device is offered by name beside the way back:
 * See activity opens the same sheet as the top bar's icon.
 */
export const ActivityKept: Story = {
  args: { ...WithHistory.args },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const see = await canvas.findByRole('button', { name: 'See activity' });
    await expect(see).toHaveAttribute('data-variant', 'outline');
    await expect(canvas.getByTestId(Handles.spaceStoppedBack)).toHaveAttribute(
      'data-variant',
      'solid'
    );
    await expect(canvas.queryByTestId(Handles.spaceActivityList)).toBeNull();
  },
};
