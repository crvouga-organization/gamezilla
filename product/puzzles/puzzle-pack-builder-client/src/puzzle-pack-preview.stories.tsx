import {
  AUTHOR_STORY_ARGS,
  AUTHOR_STORY_PACK,
  AUTHOR_STORY_PARAMETERS,
  renderAuthorStory,
} from '@product/puzzle-workspace-client/content-author-story.example';
import { StoryCountingPlayer } from '@product/puzzle-workspace-client/content-story.example';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  type PuzzlePackPreviewItem,
  PuzzlePackPreviewView,
} from './puzzle-pack-preview';

const PACK_ITEMS: readonly PuzzlePackPreviewItem[] = [
  {
    id: 'puzzle-count-to-five',
    title: 'Count to five',
    status: 'published',
    available: true,
  },
  {
    id: 'puzzle-count-to-seven',
    title: 'Count to seven',
    status: 'published',
    available: true,
  },
  {
    id: 'puzzle-count-to-nine',
    title: 'Count to nine',
    status: 'draft',
    available: true,
  },
];

const meta = {
  id: 'screens-puzzle-packs-builder-pack-preview',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Builder pack preview',
  component: PuzzlePackPreviewView,
  parameters: AUTHOR_STORY_PARAMETERS,
  args: {
    items: PACK_ITEMS,
    previewed: null,
    onSelect: fn(),
    onAddPuzzles: fn(),
    onBack: fn(),
  },
} satisfies Meta<typeof PuzzlePackPreviewView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A pack draft: its puzzles, each opening its own preview. */
export const Pack: Story = {
  render: (args) =>
    renderAuthorStory(
      {
        ...AUTHOR_STORY_ARGS,
        ...AUTHOR_STORY_PACK,
        place: { screen: 'preview', puzzleId: null },
      },
      {
        slots: () => ({
          preview: (
            <PuzzlePackPreviewView
              items={args.items}
              onSelect={args.onSelect}
              onAddPuzzles={args.onAddPuzzles}
              onBack={args.onBack}
              previewed={
                args.previewed === null
                  ? null
                  : {
                      ...args.previewed,
                      board: <StoryCountingPlayer count={0} disabled />,
                    }
              }
            />
          ),
        }),
      }
    ),
};

/** One of a pack's puzzles, named with its place in the pack, previewed. */
export const PackPuzzle: Story = {
  args: {
    previewed: {
      title: 'Count to seven',
      position: 2,
      board: null,
    },
  },
  render: (args) =>
    renderAuthorStory(
      {
        ...AUTHOR_STORY_ARGS,
        ...AUTHOR_STORY_PACK,
        place: { screen: 'preview', puzzleId: 'puzzle-count-to-seven' },
      },
      {
        slots: () => ({
          preview: (
            <PuzzlePackPreviewView
              items={args.items}
              onSelect={args.onSelect}
              onAddPuzzles={args.onAddPuzzles}
              onBack={args.onBack}
              previewed={
                args.previewed === null
                  ? null
                  : {
                      ...args.previewed,
                      board: <StoryCountingPlayer count={0} disabled />,
                    }
              }
            />
          ),
        }),
      }
    ),
};

/** A pack with no puzzles yet: nothing to preview, and where to add them. */
export const EmptyPack: Story = {
  ...Pack,
  args: { items: [] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Add a puzzle' })
    );
    await expect(args.onAddPuzzles).toHaveBeenCalledOnce();
  },
};

/** A draft puzzle with no title yet, opened from the pack: named as untitled. */
export const UntitledPuzzle: Story = {
  args: {
    items: [
      ...PACK_ITEMS,
      {
        id: 'puzzle-untitled',
        title: '',
        status: 'draft',
        available: true,
      },
    ],
    previewed: {
      title: '',
      position: 4,
      board: null,
    },
  },
  render: (args) =>
    renderAuthorStory(
      {
        ...AUTHOR_STORY_ARGS,
        ...AUTHOR_STORY_PACK,
        place: { screen: 'preview', puzzleId: 'puzzle-untitled' },
      },
      {
        slots: () => ({
          preview: (
            <PuzzlePackPreviewView
              items={args.items}
              onSelect={args.onSelect}
              onAddPuzzles={args.onAddPuzzles}
              onBack={args.onBack}
              previewed={
                args.previewed === null
                  ? null
                  : {
                      ...args.previewed,
                      board: <StoryCountingPlayer count={0} disabled />,
                    }
              }
            />
          ),
        }),
      }
    ),
};

/** A puzzle that has not reached this device is listed as unavailable. */
export const UnavailablePuzzle: Story = {
  ...Pack,
  args: {
    items: [
      ...PACK_ITEMS,
      {
        id: 'puzzle-unavailable',
        title: '',
        status: undefined,
        available: false,
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = await canvas.findByTestId(
      'content-preview-puzzle-puzzle-unavailable'
    );
    await expect(row).toHaveTextContent('Unavailable puzzle');
    await expect(within(row).queryByTestId('content-chip-status')).toBeNull();
    await expect(within(row).queryByRole('button')).toBeNull();
  },
};

/** A copy can still be previewed after its author withdraws the puzzle. */
export const WithdrawnPuzzle: Story = {
  ...Pack,
  args: {
    items: [
      {
        id: 'seven',
        title: 'Count to seven',
        available: true,
        status: 'withdrawn',
      },
    ],
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const row = await canvas.findByTestId('content-preview-puzzle-seven');
    await expect(row).toHaveTextContent('Withdrawn');
    await expect(row).not.toHaveTextContent('Draft');
    await userEvent.click(row);
    await expect(args.onSelect).toHaveBeenCalledWith('seven');
  },
};
