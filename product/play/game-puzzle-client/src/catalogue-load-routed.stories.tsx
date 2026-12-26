import { expect, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { CatalogueLoadScreenView } from './catalogue-load-screen-view';
import {
  STORY_LOAD_ARGS,
  STORY_LOAD_JOB,
  STORY_SOURCE_MISSING,
  STORY_SOURCE_UPLOADING,
  StoryCatalogueLoader,
} from './catalogue-load-story.example';

const meta = {
  id: 'screens-puzzle-feed-import-routed',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/Import routed page',
  component: CatalogueLoadScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: {
      exclude: ['frame', 'copy', 'place', 'denial', 'job', 'source'],
    },
  },
  args: STORY_LOAD_ARGS,
} satisfies Meta<typeof CatalogueLoadScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The loader on its own page under Puzzle catalogues: the page's bar names it. */
export const Load: Story = { args: { stage: 'loading', job: STORY_LOAD_JOB } };

/** The file's place on the page: its trail leads back to the loader. */
export const Source: Story = {
  args: { place: { screen: 'source' }, source: STORY_SOURCE_MISSING },
};

/** While the file is saved the page shows only that; Back leaves the loader. */
export const Saving: Story = {
  args: {
    stage: 'saving',
    place: { screen: 'source' },
    source: STORY_SOURCE_UPLOADING,
  },
};

/** What this environment holds is still being read. */
export const Reading: Story = {
  render: () => <StoryCatalogueLoader load="reading" />,
};

/** The status dropped after the loader opened: starting waits until it is back. */
export const Reconnecting: Story = {
  render: () => <StoryCatalogueLoader load="reconnecting" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByTestId('puzzle-load-hub');
    canvasElement.dispatchEvent(
      new CustomEvent('advance-story-time', { detail: 1000 })
    );
    await expect(
      await canvas.findByTestId('puzzle-load-blocked')
    ).toHaveTextContent('Connecting to puzzle status…');
  },
};
