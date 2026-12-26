import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PuzzlePacksHomeScreenView } from './puzzle-packs-home-screen-view';
import {
  LIBRARY_STORY_ARGS,
  LIBRARY_STORY_EMPTY,
  LIBRARY_STORY_PARAMETERS,
} from './puzzle-packs-library-story.example';

const meta = {
  id: 'screens-puzzle-packs-home-playtests',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Home playtests',
  component: PuzzlePacksHomeScreenView,
  parameters: LIBRARY_STORY_PARAMETERS,
  args: { ...LIBRARY_STORY_ARGS, place: { screen: 'playtests' } },
} satisfies Meta<typeof PuzzlePacksHomeScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The practice runs of the person's own drafts, each saying whether it was solved. */
export const Populated: Story = {
  args: {
    playtests: [
      ...LIBRARY_STORY_ARGS.playtests,
      {
        id: 'attempt-5',
        title: 'Five in two steps',
        completed: true,
        preview: 'target:5',
      },
    ],
  },
};

/** No playtest on the loaded page: where playtests are started, and the way to the drafts. */
export const Empty: Story = { args: LIBRARY_STORY_EMPTY };

/** The empty state's button opens the person's drafts. */
export const OpenDrafts: Story = {
  args: LIBRARY_STORY_EMPTY,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('content-playtests-drafts')
    );
    await expect(args.onOpen).toHaveBeenCalledWith({ screen: 'creations' });
  },
};

/** Playtests are still arriving and none is here yet: a spinner, not the empty art. */
export const Syncing: Story = {
  args: { ...LIBRARY_STORY_EMPTY, syncing: true },
};
