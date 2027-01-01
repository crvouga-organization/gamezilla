import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import type { ContentPlace } from '@product/puzzle-draft-client/content-places';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import {
  attemptIdOf,
  playedPuzzles,
  savedPosition,
} from './content-story-attempts.example';
import {
  countingLibrary,
  draftCopy,
  draftDocument,
  shippedEdition,
} from './content-story-editions.example';
import {
  StoryPuzzleGame,
  type StoryPuzzleGameProps,
  type StoryWrite,
} from './content-story-game.example';
import { PuzzlePackAttemptScreen } from './puzzle-pack-attempt-screen';

type PlayStoryProps = {
  readonly attemptId: string;
  readonly play: AttemptLibrary;
  readonly hint?: StoryPuzzleGameProps['hint'];
  readonly place?: ContentPlace | undefined;
  readonly content?: ReturnType<typeof countingLibrary> | undefined;
  readonly write?: StoryWrite | undefined;
  readonly onOpen: (subject: unknown) => void;
};

function PlayStory(props: PlayStoryProps) {
  return (
    <StoryPuzzleGame
      play={props.play}
      hint={props.hint}
      place={props.place}
      content={props.content}
      write={props.write}
      open={props.onOpen}
      subject={{ kind: 'attempt', attemptId: props.attemptId }}
    >
      {() => <PuzzlePackAttemptScreen attemptId={props.attemptId} />}
    </StoryPuzzleGame>
  );
}

const FIVE = shippedEdition('Count to 5');
const SEVEN = shippedEdition('Count to 7');
const NINE = shippedEdition('Count to 9');
const PACK = shippedEdition('First counts').id;

const meta = {
  id: 'screens-puzzle-packs-play',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Play',
  component: PuzzlePackAttemptScreen,
  render: (args) => (
    <PlayStory
      attemptId={args.attemptId}
      play={args.play}
      hint={args.hint}
      place={args.place}
      content={args.content}
      write={args.write}
      onOpen={args.onOpen}
    />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: {
    attemptId: attemptIdOf(FIVE),
    play: playedPuzzles([{ source: FIVE, pack: PACK, counts: [0, 2] }]),
    onOpen: fn(),
  },
} satisfies Meta<PlayStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Partway through a pack puzzle: Undo, a hint and Restart under the board. */
export const Playing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByTestId('content-undo')).toBeEnabled();
    await expect(canvas.getByTestId('content-redo')).toBeDisabled();
    const hint = canvas.getByTestId('content-hint');
    if (hint.getAttribute('data-bar-overflow') === 'true') {
      await userEvent.click(canvas.getByRole('button', { name: 'More' }));
    }
    await expect(hint).toBeVisible();
  },
};

export const HintUnavailable: Story = {
  args: { hint: () => null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const hint = await canvas.findByTestId('content-hint');
    if (hint.getAttribute('data-bar-overflow') === 'true') {
      await userEvent.click(canvas.getByRole('button', { name: 'More' }));
    }
    await userEvent.click(hint);
    await expect(
      await within(canvasElement.ownerDocument.body).findByTestId(
        'content-hint-unavailable'
      )
    ).toBeVisible();
    await expect(hint).toBeDisabled();
    await expect(canvas.getByTestId('content-undo')).toBeEnabled();
  },
};

/** The puzzle is solved: the pack's next puzzle is one press away. */
export const SolvedInPack: Story = {
  args: {
    play: playedPuzzles([
      { source: FIVE, pack: PACK, counts: [0, 2, 4, 5], stars: 3 },
    ]),
  },
  play: async () => {
    const solved = within(await screen.findByRole('dialog'));
    await expect(
      await solved.findByTestId('content-board-next-puzzle')
    ).toBeEnabled();
    await expect(solved.getByTestId('content-play-again')).toBeEnabled();
  },
};

const FINISHED_PACK = playedPuzzles([
  { source: FIVE, pack: PACK, counts: [0, 2, 4, 5], stars: 3 },
  { source: SEVEN, pack: PACK, counts: [0, 2, 4, 6, 7], stars: 3 },
  { source: NINE, pack: PACK, counts: [0, 2, 4, 6, 8, 9], stars: 2 },
]);

/** The pack's last puzzle is solved: the way on is the next pack. */
export const PackFinished: Story = {
  args: { play: FINISHED_PACK },
  play: async () => {
    const finished = within(await screen.findByRole('dialog'));
    await expect(
      await finished.findByTestId('content-next-pack')
    ).toBeEnabled();
  },
};

const slowSave = { finish: (): void => undefined };

/** The confirm was closed while the new attempt was saving: it waits under the board. */
export const RestartedWhileAway: Story = {
  args: {
    write: () =>
      new Promise<undefined>((saved) => {
        slowSave.finish = () => saved(undefined);
      }),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('content-restart'));
    await userEvent.click(await screen.findByTestId('content-restart-confirm'));
    await userEvent.keyboard('{Escape}');
    slowSave.finish();
    await canvas.findByTestId('content-open-restart', {}, { timeout: 5000 });
    if (!canvas.queryByRole('button', { name: 'Open new attempt' })) {
      await userEvent.click(canvas.getByRole('button', { name: 'More' }));
    }
    await expect(
      await canvas.findByRole('button', { name: 'Open new attempt' })
    ).toBeVisible();
    await expect(args.onOpen).not.toHaveBeenCalled();
  },
};

const progress = { screen: 'progress' } as const;

/** Progress on a solved pack puzzle: the next puzzle, play again, and the pack. */
export const ProgressSolvedInPack: Story = {
  args: { ...SolvedInPack.args, place: progress },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('content-next-puzzle')
    ).toBeVisible();
    await expect(canvas.getByTestId('content-return-pack')).toBeVisible();
  },
};

/** Progress with the whole pack solved: choose the next pack. */
export const ProgressPackFinished: Story = {
  args: { play: FINISHED_PACK, place: progress },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('content-next-pack')
    ).toBeVisible();
  },
};

const FIVE_ATTEMPT = attemptIdOf(FIVE);
const ONE_POSITION = playedPuzzles([
  { source: FIVE, pack: PACK, counts: [0, 2] },
]);

/** The puzzle went on in two places: both positions are kept to choose from. */
export const ProgressKeptPositions: Story = {
  args: {
    place: progress,
    play: {
      ...ONE_POSITION,
      positions: [
        ...ONE_POSITION.positions,
        savedPosition(FIVE_ATTEMPT, `${FIVE_ATTEMPT}-other`, [0, 1, 3]),
      ],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId(
        `content-position-${FIVE_ATTEMPT}-other`
      )
    ).toBeEnabled();
  },
};

/** The puzzle went on in very many places: more kept positions load on scroll. */
export const ProgressManyKeptPositions: Story = {
  args: {
    place: progress,
    play: {
      ...ONE_POSITION,
      positions: [
        ...ONE_POSITION.positions,
        ...Array.from({ length: 60 }, (_, index) =>
          savedPosition(FIVE_ATTEMPT, `${FIVE_ATTEMPT}-${index + 10}`, [0, 1])
        ),
      ],
    },
  },
};

const DRAFT = draftCopy('my-count', 'my-count-draft', 'My count', 'target:6');

/** Progress in a playtest of the person's own draft: back to its builder. */
export const ProgressPlaytest: Story = {
  args: {
    attemptId: attemptIdOf(DRAFT),
    place: progress,
    content: countingLibrary([], {
      documents: [draftDocument('my-count', 'puzzle', DRAFT.id)],
      drafts: [DRAFT],
    }),
    play: playedPuzzles([{ source: DRAFT, counts: [0, 2], mode: 'playtest' }]),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      await within(canvasElement).findByTestId('content-return-builder')
    );
    await expect(args.onOpen).toHaveBeenCalledWith({
      kind: 'builder',
      documentId: 'my-count',
    });
  },
};
