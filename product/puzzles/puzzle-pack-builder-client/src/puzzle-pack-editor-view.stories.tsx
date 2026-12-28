import type { PackGap } from '@product/puzzle-publication-client/content-publication-steps';
import {
  AUTHOR_STORY_ARGS,
  AUTHOR_STORY_PACK,
  AUTHOR_STORY_PARAMETERS,
  type AuthorStoryOptions,
  renderAuthorStory,
} from '@product/puzzle-workspace-client/content-author-story.example';
import { Continuation } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  PuzzlePackEditorView,
  type PuzzlePackEditorViewProps,
} from './puzzle-pack-editor-view';
import { PuzzlePackRemoval } from './puzzle-pack-items';
import {
  PACK_PUZZLES,
  PACK_STORY_CANDIDATES,
  PACK_STORY_COUNT,
  packStoryWaitingOn,
  renderCountingPreview,
  StoryPackCreate,
  StoryPackOrder,
  type StoryPackPuzzle,
} from './puzzle-pack-story.example';

type EditorSlots = {
  readonly puzzles?: readonly StoryPackPuzzle[];
  readonly create?: JSX.Element;
  readonly loadMore?: JSX.Element;
};

function storyGap(args: PuzzlePackEditorViewProps): PackGap | null {
  if (!args.readable) return 'unreadable';
  return args.count === 0 ? 'empty' : null;
}

function renderInBuilder(
  args: PuzzlePackEditorViewProps,
  slots: EditorSlots = {},
  options: Pick<AuthorStoryOptions, 'confirms'> = {}
): JSX.Element {
  const puzzles = slots.puzzles ?? PACK_PUZZLES;
  return renderAuthorStory(
    {
      ...AUTHOR_STORY_ARGS,
      ...AUTHOR_STORY_PACK,
      disabled: args.addDisabled,
      previewable: args.readable,
      copies: args.onChooseCopy === undefined ? 1 : 2,
    },
    {
      ...options,
      publication: {
        waitingOn: args.readable ? packStoryWaitingOn(puzzles) : [],
        packGap: storyGap(args),
      },
      slots: () => ({
        stage: (
          <PuzzlePackEditorView
            readable={args.readable}
            onChooseCopy={args.onChooseCopy}
            onReturnToLibrary={args.onReturnToLibrary}
            count={args.count}
            candidates={args.candidates}
            loadingCandidates={args.loadingCandidates === true}
            addDisabled={args.addDisabled}
            onAdd={args.onAdd}
            order={
              <StoryPackOrder puzzles={puzzles} disabled={args.addDisabled} />
            }
            renderPreview={renderCountingPreview}
            create={
              slots.create ?? (
                <StoryPackCreate
                  disabled={args.addDisabled}
                  first={args.count === 0}
                />
              )
            }
            loadMore={slots.loadMore}
          />
        ),
      }),
    }
  );
}

const meta = {
  id: 'screens-puzzle-packs-builder-pack-editor',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Builder pack editor',
  component: PuzzlePackEditorView,
  tags: ['autodocs'],
  render: (args) => renderInBuilder(args),
  parameters: AUTHOR_STORY_PARAMETERS,
  args: {
    readable: true,
    count: PACK_STORY_COUNT,
    order: null,
    candidates: PACK_STORY_CANDIDATES,
    addDisabled: false,
    onAdd: fn(),
    onChooseCopy: fn(),
    onReturnToLibrary: fn(),
  },
} satisfies Meta<typeof PuzzlePackEditorView>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * A pack as the builder's board: its puzzles numbered in order, each with its
 * tools, published puzzles to add and a new one to create, instead of a game
 * editor.
 */
export const InBuilder: Story = {};

/** A new pack with nothing in it yet: what to do, and the ways to add. */
export const Empty: Story = {
  args: { count: 0 },
  render: (args) => renderInBuilder(args, { puzzles: [] }),
};

/** No published puzzle is left to add: said under the search. */
export const NothingToAdd: Story = { args: { candidates: [] } };

const ONE_CANDIDATE = PACK_STORY_CANDIDATES.slice(0, 1);

/** The last page is in: nothing follows the one published puzzle. */
export const LastPage: Story = { args: { candidates: ONE_CANDIDATE } };

/**
 * A further page is on its way. The commands under the list stand where they
 * do once it is in.
 */
export const NextPageOnTheWay: Story = {
  args: { candidates: ONE_CANDIDATE, loadingCandidates: true },
  render: (args) =>
    renderInBuilder(args, {
      loadMore: (
        <Continuation
          page={{ hasMore: () => true, more: fn() }}
          loadedCount={ONE_CANDIDATE.length}
          label="Load more published puzzles"
        />
      ),
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      await canvas.findByLabelText('Find a published puzzle'),
      'hexagon'
    );
    await expect(canvas.queryByText('No matching puzzles.')).toBeNull();
  },
};

const MANY_CANDIDATES = [
  ...PACK_STORY_CANDIDATES,
  {
    id: 'revision-eleven',
    title: 'Eleven in three moves',
    caption: 'Easy',
    preview: 'target:11',
  },
  {
    id: 'revision-twenty',
    title: 'Twenty without a single step of one, all the way from nothing',
    caption: 'Hard',
    preview: 'target:20',
  },
  {
    id: 'revision-fifteen',
    title: 'Fifteen exactly',
    caption: 'Medium',
    preview: 'target:15',
  },
];

/** More published puzzles wait on a further page: the list's end loads them. */
export const MorePublished: Story = {
  args: { candidates: MANY_CANDIDATES },
  render: (args) =>
    renderInBuilder(args, {
      loadMore: (
        <Continuation
          page={{ hasMore: () => true, more: fn() }}
          loadedCount={MANY_CANDIDATES.length}
          label="Load more published puzzles"
        />
      ),
    }),
};

/** A search that matches no published puzzle says so. */
export const NoMatch: Story = {
  args: { candidates: MANY_CANDIDATES },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      await canvas.findByLabelText('Find a published puzzle'),
      'hexagon'
    );
    await expect(await canvas.findByText('No matching puzzles.')).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Clear search' })
    ).toBeEnabled();
  },
};

/** Clearing a miss restores the list. Words in any order can narrow it again. */
export const SearchByDifficulty: Story = {
  args: { candidates: MANY_CANDIDATES },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const field = await canvas.findByLabelText('Find a published puzzle');
    const order = canvas.getByTestId('content-pack-order');
    await userEvent.type(field, 'hexagon');
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Clear search' })
    );
    await expect(field).toHaveValue('');
    await expect(
      canvas.getByTestId('content-add-puzzle-revision-fifteen')
    ).toBeVisible();
    await userEvent.type(field, '  EASY  elev');
    await expect(
      canvas.queryByTestId('content-add-puzzle-revision-fifteen')
    ).toBeNull();
    const puzzle = await canvas.findByTestId(
      'content-add-puzzle-revision-eleven'
    );
    await expect(
      within(puzzle).getByTestId('content-chip-difficulty')
    ).toHaveTextContent('Easy');
    await userEvent.click(puzzle);
    await expect(args.onAdd).toHaveBeenCalledWith('revision-eleven');
    await expect(canvas.getByTestId('content-pack-order')).toBe(order);
  },
};

/** A pack change is being saved: every row, the adds and Create wait for it. */
export const Busy: Story = { args: { addDisabled: true } };

/** The working pack cannot be read: a kept draft copy is the way on. */
export const Unreadable: Story = {
  args: { readable: false },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Choose a copy' })
    );
    await expect(args.onChooseCopy).toHaveBeenCalledOnce();
  },
};

/** The pack does not open and no other copy is kept: the way out is the puzzles. */
export const UnreadableOnlyCopy: Story = {
  args: { readable: false },
  render: ({ onChooseCopy: _, ...args }) => renderInBuilder(args),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Return to puzzles' })
    );
    await expect(args.onReturnToLibrary).toHaveBeenCalledOnce();
  },
};

const MIXED_PUZZLES: readonly StoryPackPuzzle[] = [
  {
    id: 'puzzle-count-to-five',
    title: 'Count to five',
    caption: '',
    status: 'published',
  },
  {
    id: 'puzzle-borrowed',
    title: 'Twelve the hard way, by another author',
    caption: '',
    status: 'published',
    open: 'view',
  },
  {
    id: 'puzzle-count-to-nine',
    title: 'Count to nine',
    caption: 'Needs corrections',
    status: 'draft',
  },
  {
    id: 'puzzle-unavailable',
    title: 'Unavailable puzzle',
    caption: 'This copy is unavailable on this device.',
    status: undefined,
    open: null,
  },
];

/**
 * The pack holds puzzles of every standing: the author's own, another
 * author's published one (opening its edition), a draft that needs
 * corrections, and one that has not reached this device.
 */
export const MixedPuzzles: Story = {
  args: { count: MIXED_PUZZLES.length },
  render: (args) =>
    renderInBuilder(args, {
      puzzles: MIXED_PUZZLES,
    }),
};

/** A row's "…" menu: move it up or down, or take it out of the pack. */
export const RowMenu: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', {
        name: 'Move or remove Count to seven',
      })
    );
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByRole('menuitem', { name: 'Remove from pack' })
    ).toBeVisible();
  },
};

/** Taking a puzzle out asks first; the puzzle itself stays available. */
export const ConfirmRemove: Story = {
  render: (args) =>
    renderInBuilder(
      args,
      {},
      {
        confirms: () => (
          <PuzzlePackRemoval
            puzzleId="puzzle-count-to-seven"
            title="Count to seven"
            tools={{ run: fn(async () => undefined) }}
            onClose={fn()}
          />
        ),
      }
    ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect(
      await page.findByText('Remove “Count to seven” from the pack?')
    ).toBeVisible();
  },
};
