import { GameSubject } from '@product/game-ui-client/game-subject';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzleFeedSetupView } from './puzzle-feed-setup-view';
import { STORY_FEED, STORY_FEED_CONFIG } from './puzzle-screen-story.example';

const meta = {
  id: 'screens-puzzle-feed-setup',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/Setup',
  component: PuzzleFeedSetupView,
  decorators: [
    (Story) => (
      <GameSubject gameId={games.chess}>
        <Story />
      </GameSubject>
    ),
  ],
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['feed', 'notices', 'probe'] },
  },
  args: {
    stage: 'ready',
    feed: STORY_FEED,
    allowanceLabel: '',
    onStart: fn(),
    onIncludeAllPuzzles: fn(),
  },
} satisfies Meta<typeof PuzzleFeedSetupView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A puzzle is picked: the settings, and Start. */
export const Ready: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('puzzle-feed-start'));
    await expect(args.onStart).toHaveBeenCalled();
  },
};

/** A search miss can be cleared without resetting the selected theme. */
export const SearchThemes: Story = {
  args: {
    feed: { ...STORY_FEED, config: { ...STORY_FEED_CONFIG, themes: ['fork'] } },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('puzzle-more-settings'));
    await userEvent.click(await canvas.findByTestId('puzzle-theme-settings'));
    const field = await canvas.findByRole('searchbox');
    await userEvent.type(field, 'unlisted');
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Clear search' })
    );
    await expect(field).toHaveValue('');
    await userEvent.type(field, 'attack discovered');
    await userEvent.click(await canvas.findByText('Discovered attack'));
    await expect(args.feed.onChange).toHaveBeenCalledWith({
      themes: ['fork', 'discoveredAttack'],
    });
  },
};

/** A pick is pending: Start waits. */
export const Loading: Story = { args: { stage: 'loading' } };

/** Nothing synced and no connection: the feed waits to come back online. */
export const Offline: Story = { args: { stage: 'offline' } };

/** The rated limit is reached: Solve stays clickable so tapping it opens the limit modal. */
export const RatedLimitDenied: Story = {
  args: {
    stage: 'limited',
    allowanceLabel: '0 rated puzzles remaining today',
  },
};

/** Every matching puzzle is played: including played puzzles widens the feed. */
export const Empty: Story = {
  args: {
    stage: 'empty',
    feed: { ...STORY_FEED, config: { ...STORY_FEED_CONFIG, themes: ['mate'] } },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('puzzle-feed-empty-pool-action')
    );
    await expect(args.onIncludeAllPuzzles).toHaveBeenCalled();
  },
};

/** "Failed" history with nothing failed yet: the feed explains why it is empty. */
export const EmptyNoFailedYet: Story = {
  args: {
    stage: 'empty',
    feed: {
      ...STORY_FEED,
      config: { ...STORY_FEED_CONFIG, historyFilter: 'failed' },
    },
  },
};

/** A custom target: a fixed rating, whatever the player's own. */
export const CustomTarget: Story = {
  args: {
    feed: {
      ...STORY_FEED,
      config: { ...STORY_FEED_CONFIG, mode: 'custom', customRating: 1850 },
      target: 1850,
    },
  },
};

/** Spectating before the host starts: waiting for the host, nothing to set. */
export const WaitingForHost: Story = { args: { stage: 'waiting' } };

/** Pressed while offline: solving starts by itself once connected, unless cancelled. */
export const WaitingForConnection: Story = {
  args: { stage: 'offline' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('puzzle-feed-start'));
    await expect(
      await canvas.findByTestId('puzzle-feed-cancel-start')
    ).toBeVisible();
  },
};

/** The feed's settings are still being read: Solve is already there. */
export const SettingsLoading: Story = {
  args: { feed: { ...STORY_FEED, status: 'loading' } },
};

/** A guest gets the standard feed, and how to customize it. */
export const SettingsLocked: Story = {
  args: {
    feed: {
      ...STORY_FEED,
      status: 'locked',
      denial: {
        subject: 'permission',
        title: 'Sign in to customize your feed',
        body: 'Your puzzle settings are saved to your account.',
        action: { label: 'Sign in', onPress: fn() },
        dataSet: { testid: 'permission-denial', reason: 'requires_account' },
      },
    },
  },
};
