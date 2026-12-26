import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  GameHistoryScreenView,
  type HistoryData,
} from './game-history-screen-view';
import {
  HistoryStory,
  RIVAL_NAMES,
  ratedGames,
} from './game-history-story.example';
import { inputWithin } from './story-field.example';

const meta = {
  id: 'screens-history-insights',
  title: 'Screens/Space/History/Results and moves',
  component: GameHistoryScreenView,
  render: (args) => <HistoryStory history={args} />,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: { exclude: ['records', 'names', 'statistics'] },
  },
  args: {
    loading: false,
    statistics: { wins: 8, losses: 4, draws: 0 },
    records: ratedGames(12),
    names: RIVAL_NAMES,
    onSelect: fn(),
  },
} satisfies Meta<HistoryData>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

const press = async (canvasElement: HTMLElement, testId: string) => {
  const canvas = within(canvasElement);
  if (testId === 'history-compare' || testId === 'history-explore')
    await userEvent.click(await canvas.findByTestId('history-menu'));
  await userEvent.click(await canvas.findByTestId(testId));
};

const pressText = async (canvasElement: HTMLElement, text: string) =>
  userEvent.click(await within(canvasElement).findByText(text));

async function explore(canvasElement: HTMLElement, line: readonly string[]) {
  await press(canvasElement, 'history-explore');
  for (const label of line) await pressText(canvasElement, label);
}

const OPENING = [
  'Red circle · Standard board',
  'Column 4',
  'Column 3',
  'Column 5',
];

/** The explorer first asks which side: each with its results. */
export const ExploreSides: Story = {
  play: async ({ canvasElement }) => {
    await explore(canvasElement, []);
    await expect(
      await within(canvasElement).findAllByTestId('history-continuation')
    ).toHaveLength(2);
  },
};

/** Three moves in: what came next, how those games ended, and the games to open there. */
export const ExploreLine: Story = {
  play: async ({ canvasElement }) => {
    await explore(canvasElement, OPENING);
    await expect(
      await within(canvasElement).findByTestId('history-explore-position')
    ).toBeVisible();
  },
};

/** The same board reached in any order of moves counts too. */
export const ExplorePosition: Story = {
  play: async ({ canvasElement }) => {
    await explore(canvasElement, OPENING);
    await press(canvasElement, 'history-explore-position');
    await expect(
      await within(canvasElement).findByText(/Same position after move 3/)
    ).toBeVisible();
  },
};

/** A long archive is still being searched for every time the board came up. */
export const ExploreSearching: Story = {
  args: { records: ratedGames(60) },
  play: async ({ canvasElement }) => {
    await explore(canvasElement, OPENING);
    await press(canvasElement, 'history-explore-position');
    await press(canvasElement, 'history-position-any-move');
    await expect(
      await within(canvasElement).findByText('Searching loaded positions…')
    ).toBeVisible();
  },
};

/** The line has been followed to the end of its only game. */
export const ExploreEndOfLine: Story = {
  play: async ({ canvasElement }) => {
    await explore(canvasElement, [
      ...OPENING,
      'Column 3',
      'Column 6',
      'Column 3',
      'Column 7',
    ]);
    await expect(
      await within(canvasElement).findByText('No further moves in these games.')
    ).toBeVisible();
  },
};

/** A search leaves no game with the line being explored. */
export const ExploreNoMatch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await explore(canvasElement, OPENING);
    await userEvent.type(
      inputWithin(canvas.getByTestId('game-history-search')),
      '@nobody_here'
    );
    await expect(
      await canvas.findByText('No loaded games match this line and search.')
    ).toBeVisible();
  },
};

/** What a search can look for: names, dates, ratings and moves. */
export const SearchTips: Story = {
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'history-search-tips');
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(/Use @ before/)
    ).toBeVisible();
  },
};

/** Results compared by the side played. */
export const CompareSides: Story = {
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'history-compare');
    await expect(
      await within(canvasElement).findAllByTestId('performance-group')
    ).toHaveLength(2);
  },
};

/** Results against one opponent, with the way back to every group. */
export const CompareOnePlayer: Story = {
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'history-compare');
    await press(canvasElement, 'history-players');
    await pressText(canvasElement, 'jordan_plays');
    await expect(
      await within(canvasElement).findByText('jordan_plays · 4')
    ).toBeVisible();
  },
};

/** The comparison is open and the search excludes every personal result. */
export const CompareNoMatch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await press(canvasElement, 'history-compare');
    await userEvent.type(
      inputWithin(canvas.getByTestId('game-history-search')),
      '@nobody_here'
    );
    await expect(
      await canvas.findByText('No personal results match this search.')
    ).toBeVisible();
  },
};

/** Thinking time: how much clock was left, the longest turns and the recent trend. */
export const TimeUse: Story = {
  play: async ({ canvasElement, args }) => {
    await press(canvasElement, 'history-compare');
    await press(canvasElement, 'history-time-left');
    await press(canvasElement, 'history-longest-turns');
    await expect(
      await within(canvasElement).findByTestId('history-trend-1')
    ).toBeVisible();
    await press(canvasElement, 'history-turn-1');
    await expect(args.onSelect).toHaveBeenCalled();
  },
};

/** One rating over the loaded games: the graph, the net change and the biggest swings to review. */
export const Ratings: Story = {
  play: async ({ canvasElement }) => {
    await press(canvasElement, 'history-compare');
    await press(canvasElement, 'history-ratings');
    await press(canvasElement, 'performance-group');
    await expect(
      await within(canvasElement).findByTestId('history-rating-loss')
    ).toBeVisible();
  },
};

/** A rating is open and the search leaves none of its games. */
export const RatingsNoMatch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await press(canvasElement, 'history-compare');
    await press(canvasElement, 'history-ratings');
    await press(canvasElement, 'performance-group');
    await userEvent.type(
      inputWithin(canvas.getByTestId('game-history-search')),
      '@nobody_here'
    );
    await expect(
      await canvas.findByText('No rated games match this search.')
    ).toBeVisible();
  },
};
