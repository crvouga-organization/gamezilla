import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzlePacksHomeScreenView } from './puzzle-packs-home-screen-view';
import {
  LIBRARY_STORY_ARGS,
  LIBRARY_STORY_EMPTY,
  LIBRARY_STORY_PARAMETERS,
  storyBookmarks,
} from './puzzle-packs-library-story.example';

const meta = {
  id: 'screens-puzzle-packs-home-history',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Home history',
  component: PuzzlePacksHomeScreenView,
  parameters: LIBRARY_STORY_PARAMETERS,
  args: { ...LIBRARY_STORY_ARGS, place: { screen: 'history' } },
} satisfies Meta<typeof PuzzlePacksHomeScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The person's figures, then what they left unfinished and what they solved. */
export const Populated: Story = {};

/** Nothing played yet: what will appear here, and the way to the puzzles. */
export const Empty: Story = { args: LIBRARY_STORY_EMPTY };

/** The empty state's button opens Puzzle Packs. */
export const PlayFromEmpty: Story = {
  args: LIBRARY_STORY_EMPTY,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('content-history-play'));
    await expect(args.onOpen).toHaveBeenCalledWith({ screen: 'packs' });
  },
};

/** Earlier attempts wait on a further page: the figures say there are more. */
export const MorePages: Story = {
  args: { more: { owned: false, attempts: true, published: false } },
};

/** Attempts are still arriving and none is here yet: one spinner, never figures at zero or the empty art. */
export const Syncing: Story = {
  args: { ...LIBRARY_STORY_EMPTY, syncing: true },
};

/** Pressing an attempt opens it at the move it was left. */
export const OpenAttempt: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('content-attempt-attempt-1')
    );
    await expect(args.onOpenAttempt).toHaveBeenCalledWith('attempt-1');
  },
};

/** A search that matches nothing says so and offers every puzzle again. */
export const NoMatches: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      await canvas.findByRole('searchbox', { name: 'Search puzzle history' }),
      'fourteen'
    );
    await expect(await canvas.findByText('No matching puzzles')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Show all puzzles' })
    ).toBeVisible();
  },
};

/** Only the bookmarked puzzles, and where bookmarks are kept. */
export const Bookmarked: Story = {
  args: { bookmarks: storyBookmarks({ saved: ['attempt-1'] }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('content-history-bookmarks')
    );
    await expect(
      await canvas.findByText(/^Bookmarks on this device/)
    ).toBeVisible();
    await expect(canvas.queryByTestId('content-attempt-attempt-2')).toBeNull();
  },
};
