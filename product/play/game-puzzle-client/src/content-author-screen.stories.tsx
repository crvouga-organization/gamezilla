import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import {
  markWritten,
  storedText,
} from '@product/moderation-shared/user-written';
import type { ContentBuilderPlace } from '@product/puzzle-draft-client/content-places';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ContentAuthorScreen } from './content-author-screen';
import {
  countingLibrary,
  draftCopy,
  draftDocument,
  packDefinition,
  published,
} from './content-story-editions.example';
import { StoryPuzzleGame, type StoryWrite } from './content-story-game.example';

type AuthorStoryProps = {
  readonly documentId: string;
  readonly content: PuzzlePacksLibrary;
  readonly place: ContentBuilderPlace;
  readonly onOpen: (subject: unknown) => void;
};

function textOf(args: unknown, key: string): string {
  const value =
    typeof args === 'object' && args !== null ? Reflect.get(args, key) : '';
  return typeof value === 'string' ? value : '';
}

const keepCopies: StoryWrite = (name, args, update) => {
  const inPack = name === 'createPuzzleFromPack';
  const id = textOf(args, inPack ? 'packDraftId' : 'draftId');
  const documentId = textOf(args, inPack ? 'packId' : 'documentId');
  if (id === '') return undefined;
  update(({ content }) => {
    const sourceId = textOf(args, 'chosenDraftId') || textOf(args, 'parentId');
    const source = content.drafts.find((draft) => draft.id === sourceId);
    if (source === undefined) return {};
    const body = Reflect.get(Object(args), 'body');
    const written = inPack || body === undefined ? undefined : body;
    return {
      content: {
        ...content,
        documents: content.documents.map((row) =>
          row.id === documentId ? { ...row, working_draft_id: id } : row
        ),
        drafts: [
          {
            ...source,
            id,
            parent_id: source.id,
            title: markWritten(
              'puzzleTitle',
              textOf(written, 'title') || storedText(source.title)
            ),
            definition: textOf(written, 'definition') || source.definition,
          },
          ...content.drafts,
        ],
      },
    };
  });
  return undefined;
};

function AuthorStory(props: AuthorStoryProps) {
  return (
    <StoryPuzzleGame
      section="build"
      content={props.content}
      place={props.place}
      open={props.onOpen}
      write={keepCopies}
      subject={{ kind: 'builder', documentId: props.documentId }}
    >
      {() => <ContentAuthorScreen documentId={props.documentId} />}
    </StoryPuzzleGame>
  );
}

const PUZZLE = draftCopy('my-count', 'my-count-1', 'My count', 'target:6');
const PUZZLE_DOCUMENT = draftDocument('my-count', 'puzzle', PUZZLE.id);
const SHARED = [
  published('count-to-eight', 'Count to 8', 'target:8'),
  published('count-to-ten', 'Count to 10', 'target:10'),
];
const PACK = draftCopy(
  'my-pack',
  'my-pack-1',
  'Weekend counts',
  packDefinition(SHARED.slice(0, 1))
);
const PACK_DOCUMENT = draftDocument('my-pack', 'pack', PACK.id);

const PACK_ARGS = {
  documentId: 'my-pack',
  content: countingLibrary(SHARED, {
    documents: [PACK_DOCUMENT],
    drafts: [PACK],
  }),
} as const;

const meta = {
  id: 'screens-puzzle-packs-builder-session',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Builder session',
  component: ContentAuthorScreen,
  render: (args) => (
    <AuthorStory
      documentId={args.documentId}
      content={args.content}
      place={args.place}
      onOpen={args.onOpen}
    />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: {
    documentId: 'my-count',
    content: countingLibrary([], {
      documents: [PUZZLE_DOCUMENT],
      drafts: [PUZZLE],
    }),
    place: { screen: 'board' },
    onOpen: fn(),
  },
} satisfies Meta<AuthorStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** The author changed the target: the edit is kept, and Undo can take it back. */
export const EditedBoard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const target = await canvas.findByLabelText('Target');
    await userEvent.clear(target);
    await userEvent.type(target, '9');
    await waitFor(() =>
      expect(canvas.getByTestId('content-undo-draft-edit')).toBeEnabled()
    );
  },
};

/** A private playtest was started from the publish screen: it can be opened. */
export const PlaytestStarted: Story = {
  args: { place: { screen: 'publish' } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('content-start-playtest'));
    const open = canvas.getByTestId('content-open-playtest');
    await waitFor(() => expect(open).toBeEnabled());
    await userEvent.click(open);
    await expect(args.onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'attempt' })
    );
  },
};

/** A pack being put together from published puzzles, or a new one. */
export const PackBoard: Story = { args: PACK_ARGS };

/** A puzzle was created inside the pack: its draft is one press away. */
export const PackPuzzleCreated: Story = {
  args: PACK_ARGS,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('content-create-in-pack'));
    await expect(
      await canvas.findByTestId('content-open-pack-puzzle')
    ).toBeVisible();
  },
};

/** Many published puzzles to choose from: more load on scroll. */
export const PackManyCandidates: Story = {
  args: {
    ...PACK_ARGS,
    content: countingLibrary(
      Array.from({ length: 70 }, (_, index) =>
        published(
          `shared-${index + 10}`,
          `Count to ${index + 10}`,
          `target:${index + 10}`
        )
      ),
      { documents: [PACK_DOCUMENT], drafts: [PACK] }
    ),
  },
};

/** A long-edited draft: more of its kept copies load on scroll. */
export const ManyKeptCopies: Story = {
  args: {
    place: { screen: 'copies' },
    content: countingLibrary([], {
      documents: [PUZZLE_DOCUMENT],
      drafts: [
        PUZZLE,
        ...Array.from({ length: 70 }, (_, index) =>
          draftCopy(
            'my-count',
            `my-count-${index + 10}`,
            `Count to ${index + 10}`,
            `target:${index + 10}`
          )
        ),
      ],
    }),
  },
};
