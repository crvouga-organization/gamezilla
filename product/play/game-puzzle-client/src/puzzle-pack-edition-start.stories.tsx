import type { AttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { playedPuzzles } from './content-story-attempts.example';
import {
  countingLibrary,
  published,
  shippedEdition,
} from './content-story-editions.example';
import { NOTHING_PLAYED, StoryPuzzleGame } from './content-story-game.example';
import { ContentEditionScreen } from './puzzle-pack-edition-screen';

type EditionStoryProps = {
  readonly revisionId: string;
  readonly play: AttemptLibrary;
  readonly onOpen: (subject: unknown) => void;
};

const SHARED = published('count-to-eight', 'Count to 8', 'target:8');
const LIBRARY = countingLibrary([SHARED]);

function EditionStory(props: EditionStoryProps) {
  return (
    <StoryPuzzleGame
      content={LIBRARY}
      play={props.play}
      open={props.onOpen}
      subject={{
        kind: 'edition',
        revisionId: props.revisionId,
        packRevisionId: null,
      }}
    >
      {() => (
        <ContentEditionScreen
          revisionId={props.revisionId}
          packRevisionId={null}
        />
      )}
    </StoryPuzzleGame>
  );
}

const FIVE = shippedEdition('Count to 5');
const SEVEN = shippedEdition('Count to 7');
const PACK = shippedEdition('First counts').id;

const meta = {
  id: 'screens-puzzle-packs-edition-start',
  title: 'Screens/Space/Puzzle Practice/Puzzle Packs/Edition start',
  component: ContentEditionScreen,
  render: (args) => (
    <EditionStory
      revisionId={args.revisionId}
      play={args.play}
      onOpen={args.onOpen}
    />
  ),
  parameters: {
    appRouter: true,
    appViewport: true,
    controls: { disable: true },
  },
  args: {
    revisionId: SHARED.revision.id,
    play: NOTHING_PLAYED,
    onOpen: fn(),
  },
} satisfies Meta<EditionStoryProps>;
export default meta;
type Story = StoryObj<Omit<typeof meta, 'component'>>;

/** Partway through someone's published puzzle: Continue leads, Start over is beside it. */
export const ContinueOrStartOver: Story = {
  args: {
    play: playedPuzzles([{ source: SHARED.revision, counts: [0, 2, 4] }]),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('content-start-attempt')
    ).toBeEnabled();
    await userEvent.click(canvas.getByTestId('content-continue-attempt'));
    await expect(args.onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'attempt' })
    );
  },
};

/** A pack partway solved: the stars earned so far, and its next puzzle. */
export const PackWithStars: Story = {
  args: {
    revisionId: PACK,
    play: playedPuzzles([
      { source: FIVE, pack: PACK, counts: [0, 2, 4, 5], stars: 3 },
      { source: SEVEN, pack: PACK, counts: [0, 1, 3, 5, 7], stars: 2 },
    ]),
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByTestId('content-pack-stars')
    ).toBeVisible();
  },
};
