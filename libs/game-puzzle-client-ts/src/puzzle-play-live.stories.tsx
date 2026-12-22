import { createRouter, memoryHistory } from '@solidjs/router';
import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzlePlayScreen } from './puzzle-play-screen';
import {
  STORY_HOST_SOLVING,
  STORY_PUZZLES,
  StoryPuzzleTraining,
  trainingTables,
} from './puzzle-story-training.example';

const [, NET] = STORY_PUZZLES;

type PlayStoryProps = {
  readonly role: 'host' | 'guest';
  readonly state?:
    | Parameters<typeof StoryPuzzleTraining>[0]['state']
    | undefined;
};

function PlayStory(props: PlayStoryProps) {
  const Router = createRouter({
    routes: [{ path: '*', component: PuzzlePlayScreen }],
    history: memoryHistory(),
  });
  return (
    <StoryPuzzleTraining
      role={props.role}
      state={props.state}
      tables={trainingTables(props.role === 'guest' ? [NET] : undefined)}
    >
      {() => <Router>{(route) => route.children}</Router>}
    </StoryPuzzleTraining>
  );
}

const meta = {
  id: 'screens-puzzles-in-a-space',
  title: 'Screens/Space/Puzzles/In a space',
  component: PuzzlePlayScreen,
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
    await expect(await canvas.findByTestId('chess-puzzle-daily')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Puzzle sprint' })
    ).toBeVisible();
  },
};

/** A guest watches the host solve: who suggested which move, and theirs to clear. */
export const GuestSuggesting: Story = {
  args: { role: 'guest', state: STORY_HOST_SOLVING },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('chess-puzzle-recommendation-clear')
    ).toBeVisible();
    await expect(await canvas.findByText('grace')).toBeVisible();
  },
};
