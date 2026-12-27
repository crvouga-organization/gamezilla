import { createRouter, memoryHistory } from '@solidjs/router';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  DailyPuzzlePlayScreen,
  PuzzleFeedPlayScreen,
} from './puzzle-feed-play-screen';
import {
  puzzleModeTables,
  STORY_HOST_SOLVING,
  STORY_PUZZLES,
  StoryPuzzleModes,
} from './puzzle-modes-story.example';

const [, NET] = STORY_PUZZLES;

type PlayStoryProps = {
  readonly role: 'host' | 'guest';
  readonly daily?: boolean | undefined;
  readonly state?: Parameters<typeof StoryPuzzleModes>[0]['state'] | undefined;
};

function PlayStory(props: PlayStoryProps) {
  const Router = createRouter({
    routes: [
      {
        path: '*',
        component: props.daily ? DailyPuzzlePlayScreen : PuzzleFeedPlayScreen,
      },
    ],
    history: memoryHistory(),
  });
  return (
    <StoryPuzzleModes
      role={props.role}
      state={props.state}
      tables={puzzleModeTables(props.role === 'guest' ? [NET] : undefined)}
    >
      {() => <Router>{(route) => route.children}</Router>}
    </StoryPuzzleModes>
  );
}

const meta = {
  id: 'screens-puzzle-feed-in-a-space',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/In a space',
  component: PuzzleFeedPlayScreen,
  render: (args) => (
    <PlayStory role={args.role} state={args.state} daily={args.daily} />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: { role: 'host' },
} satisfies Meta<PlayStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Feed setup only offers the feed. */
export const HostSetup: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('puzzle-feed-start')).toBeVisible();
    await expect(canvas.queryByTestId('puzzle-feed-daily')).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: 'Puzzle Sprint' })
    ).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: 'Puzzle Survival' })
    ).toBeNull();
  },
};

export const DailyPuzzle: Story = {
  args: { daily: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('puzzle-feed-daily')).toBeEnabled();
    await expect(canvas.queryByTestId('puzzle-feed-start')).toBeNull();
    await expect(canvas.getByTestId('puzzle-feed-daily-archive')).toBeEnabled();
  },
};

export const DailySpectator: Story = {
  args: { role: 'guest', daily: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Waiting for the host')).toBeVisible();
    await expect(canvas.queryByTestId('puzzle-feed-daily')).toBeNull();
  },
};

/** A guest watches the host solve: who suggested which move, and theirs to clear. */
export const GuestSuggesting: Story = {
  args: { role: 'guest', state: STORY_HOST_SOLVING },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('puzzle-feed-recommendation-clear')
    ).toBeVisible();
    await expect(await canvas.findByText('grace')).toBeVisible();
  },
};
