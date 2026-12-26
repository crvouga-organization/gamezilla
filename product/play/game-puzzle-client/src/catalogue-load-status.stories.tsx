import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { CatalogueLoadScreenView } from './catalogue-load-screen-view';
import { STORY_LOAD_ARGS } from './catalogue-load-story.example';

const meta = {
  id: 'screens-puzzle-feed-import-status',
  title: 'Screens/Space/Puzzle Practice/Puzzle Feed/Import status',
  component: CatalogueLoadScreenView,
  tags: ['autodocs'],
  parameters: {
    appRouter: true,
    controls: {
      exclude: ['frame', 'copy', 'place', 'denial', 'job', 'source'],
    },
  },
  args: {
    ...STORY_LOAD_ARGS,
    stage: 'denied',
    place: { screen: 'status' },
    pool: null,
    denial: {
      subject: 'permission',
      title: 'Only the puzzle team can load puzzles',
      body: 'Ask an administrator for puzzle team access.',
      dataSet: { testid: 'permission-denial', reason: 'not_granted' },
    },
  },
} satisfies Meta<typeof CatalogueLoadScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Anyone outside the puzzle team is told why, and shown nothing of the load. */
export const Denied: Story = {};

/** Denied while offline: the denial alone, with no connection notice over it. */
export const DeniedOffline: Story = { args: { link: 'offline' } };
