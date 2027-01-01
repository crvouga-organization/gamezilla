import {
  StoryPackAttempt,
  type StoryPackPuzzle,
  storyFigures,
} from '@product/game-puzzle-client/puzzle-pack-attempt-story.example';
import type { PuzzlePackPlayerProps } from '@product/game-puzzle-client/puzzle-packs-client';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import { numberlinkSeedPacks } from '@product/numberlink-shared/numberlink-seed-packs';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { numberlinkContentFrame } from './numberlink-content-frame';
import { NumberlinkPlayer } from './numberlink-player';
import { NumberlinkReview } from './numberlink-replay';

const { rules } = numberlinkPuzzlePacks;
type ShippedPuzzle = (typeof numberlinkSeedPacks)[number]['puzzles'][number];

function shipped(packIndex: number, position: number) {
  const pack = numberlinkSeedPacks[packIndex];
  const puzzle = pack?.puzzles[position - 1];
  if (pack === undefined || puzzle === undefined)
    throw new Error('Missing Numberlink catalog puzzle');
  const story: StoryPackPuzzle = {
    title: puzzle.title,
    difficulty: puzzle.difficulty,
    description: puzzle.description,
    pack: { title: pack.title, position, total: pack.puzzles.length },
  };
  return { puzzle, story, next: pack.puzzles[position]?.title };
}

function played(puzzle: ShippedPuzzle, solved: boolean): string {
  let change = rules.initial(puzzle.definition);
  for (const action of solved ? puzzle.witness : [])
    if (change.accepted)
      change = rules.apply(puzzle.definition, change.state, action);
  if (!change.accepted) throw new Error('A shipped witness was refused');
  return change.state;
}

const FIGURE_SOURCE = {
  content: numberlinkPuzzlePacks,
  client: { frame: numberlinkContentFrame },
};

function figures(definition: string, state: string) {
  return storyFigures(FIGURE_SOURCE, definition, state);
}

function CatalogAttempt(
  props: PuzzlePackPlayerProps & {
    readonly entry: ReturnType<typeof shipped>;
  }
): JSX.Element {
  const entry = untrack(() => props.entry);

  const [state, setState] = createSignal(untrack(() => props.state));
  const onAction = (action: string) => {
    const next = rules.apply(props.definition, state(), action);
    if (next.accepted) setState(next.state);
    props.onAction(action);
  };
  return (
    <StoryPackAttempt
      puzzle={entry.story}
      complete={rules.complete(props.definition, state())}
      played={state() !== played(entry.puzzle, false)}
      figures={figures(props.definition, state())}
      support={
        <NumberlinkReview
          definition={props.definition}
          state={state()}
          disabled={props.disabled}
          onAction={onAction}
        />
      }
      next={
        entry.next === undefined ? undefined : { title: entry.next, open: fn() }
      }
      player={
        <NumberlinkPlayer
          definition={props.definition}
          disabled={props.disabled}
          pathPreview={props.pathPreview}
          context={props.context}
          onAction={onAction}
          state={state()}
        />
      }
    />
  );
}

const meta = {
  id: 'screens-games-numberlink-catalog',
  title: 'Screens/Space/Boards/Numberlink/Catalog',
  component: NumberlinkPlayer,
  tags: ['autodocs'],
  parameters: { appRouter: true },
} satisfies Meta<typeof NumberlinkPlayer>;
export default meta;
type Story = StoryObj<typeof meta>;

function catalogStory(packIndex: number, position: number, solved = false) {
  const entry = shipped(packIndex, position);
  return {
    args: {
      definition: entry.puzzle.definition,
      state: played(entry.puzzle, solved),
      disabled: false,
      onAction: fn(),
    },
    render: (args: PuzzlePackPlayerProps) => (
      <CatalogAttempt
        definition={args.definition}
        state={args.state}
        disabled={args.disabled}
        onAction={args.onAction}
        pathPreview={args.pathPreview}
        context={args.context}
        entry={entry}
      />
    ),
  } satisfies Story;
}

/** The first five-by-five board of the first pack, ready to draw. */
export const FirstThreads: Story = { ...catalogStory(0, 9) };

const blocked = catalogStory(0, 9);

export const CheckPaths: Story = {
  ...blocked,
  args: {
    ...blocked.args,
    state: JSON.stringify({
      paths: [
        {
          pairId: 'B',
          cells: [
            { x: 2, y: 2 },
            { x: 2, y: 1 },
            { x: 2, y: 0 },
          ],
        },
      ],
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const check = await canvas.findByRole('button', { name: 'Check paths' });
    check.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = within(
      await canvas.findByRole('dialog', { name: 'Path check' })
    );
    await expect(
      await dialog.findByText(/Pair 1 is cut off. Try shortening path 2/)
    ).toBeVisible();
    await userEvent.click(dialog.getByTestId('numberlink-review-close'));
    await expect(args.onAction).not.toHaveBeenCalled();
    await expect(check).toBeVisible();
  },
};

export const CheckEmptySpace: Story = {
  ...blocked,
  args: {
    ...blocked.args,
    state: JSON.stringify({
      paths: [
        {
          pairId: 'D',
          cells: [
            { x: 1, y: 3 },
            { x: 1, y: 4 },
            { x: 2, y: 4 },
          ],
        },
      ],
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Check paths' })
    );
    const dialog = within(
      await canvas.findByRole('dialog', { name: 'Path check' })
    );
    await expect(
      await dialog.findByText(/A5 needs a way in and a way out/)
    ).toBeVisible();
    await expect(
      dialog.getByTestId('numberlink-board-cell-20')
    ).toHaveAttribute('aria-current', 'true');
    await userEvent.click(dialog.getByTestId('numberlink-review-close'));
    await expect(args.onAction).not.toHaveBeenCalled();
    await expect(
      canvas.getByRole('button', { name: 'C5: path 4, unfinished' })
    ).toBeVisible();
  },
};

const bridge = catalogStory(10, 1);

/** The bridge is full, but the shortcut in path 1 skips the bottom-left corner. */
export const CheckGaps: Story = {
  ...bridge,
  args: {
    ...bridge.args,
    state: JSON.stringify({
      paths: (
        [
          ['A', [0, 1, 5, 9, 13]],
          ['B', [2, 6, 5, 4]],
          ['C', [3, 7, 11, 15, 14, 10]],
        ] as const
      ).map(([pairId, cells]) => ({
        pairId,
        cells: cells.map((i) => ({ x: i % 4, y: Math.floor(i / 4) })),
      })),
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const check = await canvas.findByRole('button', { name: 'Check paths' });
    check.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = within(
      await canvas.findByRole('dialog', { name: 'Path check' })
    );
    const feedback = await dialog.findByText(/2 gaps left. A3 is empty/);
    await expect(feedback).toBeVisible();
    await expect(dialog.getByTestId('numberlink-board-cell-8')).toHaveAttribute(
      'aria-current',
      'true'
    );
    await expect(feedback).toHaveTextContent(
      /Try redrawing just path 1 from A1 to B4/
    );
    const redraw = dialog.getByRole('button', { name: 'Redraw path 1' });
    await userEvent.click(redraw);
    await expect(dialog.getByTestId('numberlink-board-cell-0')).toHaveFocus();
    await userEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    await expect(
      dialog.getByRole('button', { name: 'Redraw path 1' })
    ).toHaveFocus();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};

export const ReviewPaths: Story = {
  ...catalogStory(0, 9, true),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByTestId('game-result-close'));
    const review = await canvas.findByRole('button', { name: 'Review paths' });
    review.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = within(
      await canvas.findByRole('dialog', { name: 'Your solution' })
    );
    const button = (name: string) => dialog.getByRole('button', { name });
    const joined = () =>
      dialog.queryAllByRole('button', { name: /endpoint .*, connected$/ });
    await expect(joined()).toHaveLength(0);
    await expect(button('Previous path')).toBeDisabled();
    await expect(button('Practice this path')).toBeDisabled();
    button('Next path').focus();
    await userEvent.keyboard('{Enter}');
    await expect(joined()).toHaveLength(2);
    await userEvent.click(button('Practice this path'));
    await expect(joined()).toHaveLength(6);
    dialog.getByRole('button', { name: /^A1: endpoint 1/ }).focus();
    await userEvent.keyboard(
      '{Enter}{ArrowRight}{ArrowRight}{ArrowRight}{Enter}'
    );
    await expect(dialog.getByRole('status')).toHaveTextContent(
      'Pair 1 complete'
    );
    await expect(joined()).toHaveLength(8);
    await expect(args.onAction).not.toHaveBeenCalled();
    await userEvent.click(button('Try again'));
    await expect(joined()).toHaveLength(6);
    await userEvent.click(button('Back to review'));
    await expect(joined()).toHaveLength(2);
    await expect(dialog.getByText(/Path 1 of 4/)).toBeVisible();
    await userEvent.click(button('Show last path'));
    await expect(joined()).toHaveLength(8);
    await expect(button('Next path')).toBeDisabled();
    await userEvent.click(button('Show only the current path'));
    await expect(joined()).toHaveLength(2);
    await userEvent.click(button('Previous path'));
    await expect(dialog.getByText(/Path 3 of 4/)).toBeVisible();
    await userEvent.click(button('Show paths together'));
    await expect(joined()).toHaveLength(6);
    await userEvent.click(button('Show starting board'));
    await expect(joined()).toHaveLength(0);
    await userEvent.click(dialog.getByTestId('numberlink-review-close'));
    await expect(args.onAction).not.toHaveBeenCalled();
    await expect(
      canvas.getAllByRole('button', { name: /endpoint .*, connected$/ })
    ).toHaveLength(8);
  },
};

/** A shipped open-field board, filled by its witness. */
export const OpenFieldsSolved: Story = {
  ...catalogStory(9, 1, true),
};

/** The first fifteen-by-fifteen marathon board, fresh. */
export const Marathon: Story = { ...catalogStory(19, 1) };

/** The same marathon board joined by its witness. */
export const MarathonSolved: Story = {
  ...catalogStory(19, 1, true),
};

/**
 * The last board of the first pack, joined by its witness: solved, and with
 * no next puzzle in the pack, only the pack overview is offered.
 */
export const PackFinaleSolved: Story = {
  ...catalogStory(0, 32, true),
};
