import { Region } from '@platform/ui-semantic-client/semantic-section';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  createJSXDecorator,
  type Meta,
  type StoryObj,
} from 'storybook-solidjs-vite';
import { POPULATED_LEADERBOARD } from './profile-match-leaderboard.example';
import {
  type MatchLeaderboardState,
  ProfileMatchLeaderboardView,
} from './profile-match-leaderboard-view';

const onProfile = createJSXDecorator((Story) => (
  <Region purpose="inspection">
    <Story />
  </Region>
));

const meta = {
  id: 'profile-match-leaderboard',
  title: 'Screens/Profile/Match leaderboard',
  tags: ['autodocs', 'viewport-responsive'],
  decorators: [onProfile],
  component: ProfileMatchLeaderboardView,
  parameters: { appRouter: true },
  args: {
    myId: 'mika',
    name: (person) => person,
    state: {
      kind: 'ready',
      notice: null,
      values: { entries: [], games: [] },
    },
    onRetry: fn(),
    onFindMatch: fn(),
  },
} satisfies Meta<typeof ProfileMatchLeaderboardView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nobody to rank yet: why, and where to play a first match. */
export const Empty: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Find a match' }));
    await expect(args.onFindMatch).toHaveBeenCalledOnce();
  },
};

export const VisitorEmpty: Story = {
  args: { ownerId: 'juniper' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/This player has no completed rated games/)
    ).toBeVisible();
    await expect(canvas.queryByText('Find a match')).toBeNull();
    await expect(canvas.queryByText('Rating')).toBeNull();
  },
};

export const Visitor: Story = {
  args: { state: POPULATED_LEADERBOARD, ownerId: 'mika', myId: 'juniper' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/#1 of 4/)).toHaveTextContent('mika');
    await expect(
      canvas.getByTestId('profile-standing-juniper')
    ).toHaveTextContent('You');
    await expect(canvas.queryByText('Rating')).toBeNull();
  },
};
export const Downloading: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'downloading' } },
};
/** Offline before the results first downloaded: worded as in the match activity. */
export const NotOnThisDevice: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'offline' } },
};
export const Failed: Story = {
  args: { state: { kind: 'not_downloaded', sync: 'failed' } },
  play: async ({ canvasElement, args }) => {
    const section = within(canvasElement).getByTestId(
      'profile-match-leaderboard'
    );
    await userEvent.click(within(section).getByRole('button'));
    await expect(args.onRetry).toHaveBeenCalledOnce();
  },
};
export const TiedLeaders: Story = {
  args: {
    state: {
      kind: 'ready',
      notice: null,
      values: {
        games: [],
        entries: [
          { person: 'juniper', rank: 1, wins: 4, games: 10 },
          { person: 'mika', rank: 1, wins: 4, games: 15 },
          { person: 'sasha', rank: 3, wins: 2, games: 5 },
          { person: 'avery', rank: 4, wins: 0, games: 3 },
        ],
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(3);
    await expect(canvas.getByTestId('profile-standing-mika')).toHaveTextContent(
      'You'
    );
    await userEvent.click(
      canvas.getByRole('button', { name: 'Show more players' })
    );
    await expect(canvas.getAllByRole('listitem')).toHaveLength(4);
    await expect(
      canvas.getByTestId('profile-standing-avery')
    ).toHaveTextContent('0 wins');
  },
};

/** Several games played: a game picker over the standings, all games first. */
export const PerGame: Story = {
  args: { state: POPULATED_LEADERBOARD },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('profile-leaderboard-game')).toBeVisible();
    await expect(canvas.getByTestId('profile-standing-mika')).toHaveTextContent(
      'You'
    );
  },
};

const RUNNERS_UP: MatchLeaderboardState = {
  kind: 'ready',
  notice: null,
  values: {
    total: 24,
    entries: [
      { person: 'juniper', rank: 1, wins: 9, games: 14 },
      { person: 'sasha', rank: 2, wins: 7, games: 11 },
      { person: 'avery', rank: 3, wins: 6, games: 12 },
      { person: 'theo', rank: 4, wins: 4, games: 9 },
      { person: 'mika', rank: 5, wins: 2, games: 8 },
    ],
    games: [
      {
        id: 'game-a',
        name: 'Chess',
        speeds: ['bullet', 'blitz', 'daily'],
        entries: [
          { person: 'juniper', rank: 1, wins: 5, games: 6 },
          { person: 'mika', rank: 2, wins: 2, games: 6 },
        ],
      },
    ],
  },
};

/** Fifth of twenty-four: one press goes from the leaders to the person's own place. */
export const FindMyPlace: Story = {
  args: { state: RUNNERS_UP },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Find my place' })
    );
    await expect(
      await canvas.findByTestId('profile-standing-mika')
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Show leaders' })
    ).toBeVisible();
  },
};

/** A game played at several speeds: a speed picker narrows its standings. */
export const PerSpeed: Story = {
  args: {
    state: RUNNERS_UP,
    readSpeed: () => () => ({
      kind: 'ready',
      notice: null,
      values: {
        entries: [
          { person: 'mika', rank: 1, wins: 2, games: 3 },
          { person: 'juniper', rank: 2, wins: 1, games: 3 },
        ],
      },
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Chess')).toBeVisible();
    await expect(
      await within(canvasElement).findByTestId('profile-leaderboard-speed')
    ).toBeVisible();
  },
};

/** Offline with results saved earlier: the standings, and when they were saved. */
export const SavedOffline: Story = {
  args: {
    state:
      POPULATED_LEADERBOARD.kind === 'ready'
        ? {
            ...POPULATED_LEADERBOARD,
            notice: { kind: 'offline', validatedAt: '2026-11-30T07:30:00Z' },
          }
        : POPULATED_LEADERBOARD,
  },
};

/** An account that may not see match results is told so. */
export const Denied: Story = { args: { state: { kind: 'denied' } } };
