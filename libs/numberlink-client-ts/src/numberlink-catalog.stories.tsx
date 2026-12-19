import {
  StoryPackAttempt,
  type StoryPackPuzzle,
} from '@libs/game-puzzle-client-ts/content-attempt-story.example';
import type { PuzzlePlayerProps } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { numberlinkSeedPacks } from '@libs/numberlink-shared-ts/numberlink-seed-packs';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { numberlinkContentFrame } from './numberlink-content-frame';
import { NumberlinkPlayer } from './numberlink-player';
import { NumberlinkReview } from './numberlink-replay';

const { rules } = numberlinkPuzzleContent;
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

function figures(definition: string, state: string) {
  const values = numberlinkPuzzleContent.statistics?.(definition, state) ?? {};
  return Object.entries(numberlinkContentFrame.stats).map(([key, label]) => ({
    key,
    label: label(),
    value: String(values[key] ?? 0),
  }));
}

function CatalogAttempt(
  props: PuzzlePlayerProps & {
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
    render: (args: PuzzlePlayerProps) => (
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
      dialog.getByText(/Pair 1 is cut off. Try shortening path 2/)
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
      dialog.getByText(/A5 needs a way in and a way out/)
    ).toBeVisible();
    await userEvent.click(dialog.getByTestId('numberlink-review-close'));
    await expect(args.onAction).not.toHaveBeenCalled();
    await expect(
      canvas.getByRole('button', { name: 'C5: path 4, unfinished' })
    ).toBeVisible();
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
    button('Next path').focus();
    await userEvent.keyboard('{Enter}');
    await expect(joined()).toHaveLength(2);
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
