import { createRouter, memoryHistory } from '@solidjs/router';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzleFeedPlayScreen } from './puzzle-feed-play-screen';
import {
  puzzleModeTables,
  STORY_HOST_SOLVING,
  STORY_PUZZLES,
  StoryPuzzleModes,
} from './puzzle-modes-story.example';

const [, NET] = STORY_PUZZLES;

type PlayStoryProps = {
  readonly role: 'host' | 'guest';
  readonly state?: Parameters<typeof StoryPuzzleModes>[0]['state'] | undefined;
};

function PlayStory(props: PlayStoryProps) {
  const Router = createRouter({
    routes: [{ path: '*', component: PuzzleFeedPlayScreen }],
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
  render: (args) => <PlayStory role={args.role} state={args.state} />,
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: { role: 'host' },
} satisfies Meta<PlayStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** The host about to start: today's puzzle, a sprint or survival, or the feed. */
export const HostSetup: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('puzzle-feed-daily')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Puzzle Sprint' })
    ).toBeVisible();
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
