import {
  StoryPackAttempt,
  type StoryPackPuzzle,
  storyFigures,
} from '@product/game-puzzle-client/puzzle-pack-attempt-story.example';
import { numberlinkPuzzlePacks } from '@product/numberlink-shared/numberlink-puzzle-packs';
import {
  honeycomb,
  overpasses,
  portals,
  seams,
  signals,
  silhouettes,
} from '@product/numberlink-shared/numberlink-routes';
import { ContentGameProvider } from '@product/puzzle-draft-client/game-context';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { numberlinkContentFrame } from './numberlink-content-frame';
import { cutThroughWithPointer } from './numberlink-cut-through.example';
import { numberlinkGameClient } from './numberlink-game-client';
import { numberlinkGeometry } from './numberlink-geometry.example';
import { NumberlinkPlayer } from './numberlink-player';
import {
  DENSE_NUMBERLINK,
  FIVE_BY_FIVE,
  LONG_LABEL_NUMBERLINK,
  PATH_1,
  PATH_3,
  PATH_4,
  SOLUTION,
} from './numberlink-player.example';
import { recoverWithPointer } from './numberlink-pointer-recovery.example';

function progress(paths: typeof SOLUTION): string {
  return JSON.stringify({ paths });
}

function hasPaths(state: string): boolean {
  try {
    const progress: unknown = JSON.parse(state);
    return (
      typeof progress === 'object' &&
      progress !== null &&
      'paths' in progress &&
      Array.isArray(progress.paths) &&
      progress.paths.length > 0
    );
  } catch {
    return false;
  }
}

const FIGURE_SOURCE = {
  content: numberlinkPuzzlePacks,
  client: { frame: numberlinkContentFrame },
};

function figures(definition: string, state: string) {
  return storyFigures(FIGURE_SOURCE, definition, state);
}

const PUZZLE: StoryPackPuzzle = {
  title: 'Five pairs',
  difficulty: 'Medium',
  description: 'Join each pair of numbers and fill every square.',
  pack: { title: 'Linking practice', position: 2, total: 5 },
};

const meta = {
  id: 'screens-games-numberlink-puzzle',
  title: 'Screens/Space/Boards/Numberlink/Puzzle',
  component: NumberlinkPlayer,
  tags: ['autodocs'],
  render: (args) => (
    <StoryPackAttempt
      puzzle={PUZZLE}
      disabled={args.disabled}
      saving={args.disabled}
      complete={numberlinkPuzzlePacks.rules.complete(
        args.definition,
        args.state
      )}
      played={hasPaths(args.state)}
      figures={figures(args.definition, args.state)}
      player={
        <NumberlinkPlayer
          definition={args.definition}
          state={args.state}
          disabled={args.disabled}
          onAction={args.onAction}
          pathPreview={args.pathPreview}
          context={args.context}
        />
      }
    />
  ),
  parameters: { appRouter: true, controls: { exclude: ['onAction'] } },
  args: {
    definition: JSON.stringify(FIVE_BY_FIVE),
    state: progress([]),
    disabled: false,
    onAction: fn(),
    context: { kind: 'pack', shellOffersWayOn: true },
  },
} satisfies Meta<typeof NumberlinkPlayer>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A fresh attempt: only the numbered endpoints, every cell to fill. */
export const Fresh: Story = {
  play: async ({ canvasElement }) => {
    await numberlinkGeometry(canvasElement);
  },
};

/** Matching labels remain the primary cue when every pair shares one color. */
export const SameColorPairs: Story = {
  args: {
    definition: JSON.stringify({
      ...FIVE_BY_FIVE,
      pairs: FIVE_BY_FIVE.pairs.map((pair) => ({ ...pair, color: 'blue' })),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const label of ['1', '2', '3', '4', '5']) {
      await expect(
        canvas.getAllByRole('button', {
          name: new RegExp(`endpoint ${label}, unfinished$`),
        })
      ).toHaveLength(2);
    }
  },
};

/** Two pairs joined and a third begun: joined pairs read as connected. */
export const InProgress: Story = {
  play: async ({ canvasElement }) => {
    await numberlinkGeometry(canvasElement);
  },
  args: {
    state: progress([
      PATH_1,
      PATH_3,
      { pairId: 'pair-4', cells: PATH_4.cells.slice(0, 2) },
    ]),
  },
};

/** Every pair joined and every cell covered. */
export const Solved: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await canvas.findByRole('dialog', { name: 'Puzzle solved' });
    await userEvent.click(within(dialog).getByTestId('content-open-progress'));
    await expect(
      canvas.getByTestId('content-attempt-complete')
    ).toHaveTextContent('Completion saved');
  },
  args: { state: progress(SOLUTION), disabled: false },
  render: (args) => {
    const [next, setNext] = createSignal(false);
    return (
      <StoryPackAttempt
        puzzle={
          next()
            ? {
                ...PUZZLE,
                title: 'Five pairs practice',
                pack: { title: 'Linking practice', position: 3, total: 5 },
              }
            : PUZZLE
        }
        complete={!next()}
        next={{ title: 'Five pairs practice', open: () => setNext(true) }}
        player={
          <NumberlinkPlayer
            definition={args.definition}
            disabled={args.disabled}
            onAction={args.onAction}
            pathPreview={args.pathPreview}
            context={args.context}
            state={next() ? progress([]) : args.state}
          />
        }
      />
    );
  },
};

export const NextPuzzle: Story = {
  ...Solved,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getAllByRole('button', { name: /endpoint .*, connected$/ })
    ).toHaveLength(10);
    const dialog = await canvas.findByRole('dialog', { name: 'Puzzle solved' });
    await userEvent.click(within(dialog).getByTestId('content-open-progress'));
    await userEvent.click(canvas.getByTestId('content-next-puzzle'));
    await userEvent.click(canvas.getByTestId('content-return-board'));
    await expect(
      canvas.queryAllByRole('button', { name: /endpoint .*, connected$/ })
    ).toHaveLength(0);
  },
};

/** While the shared player is not taking moves, nothing can be drawn. */
export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('content-position-save-status')
    ).toHaveTextContent('Saving your position');
  },
};

const returnToPack = fn();

export const Unreadable: Story = {
  args: {
    definition: '{}',
    context: { kind: 'pack', shellOffersWayOn: true, onOpenPack: returnToPack },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const notice = canvas.getByTestId('numberlink-unreadable');
    await expect(notice).toHaveTextContent('This puzzle cannot be opened.');
    await expect(
      canvas.queryByRole('button', { name: 'More puzzles' })
    ).toBeNull();
    const overview = within(notice).getByRole('button', {
      name: 'Pack overview',
    });
    returnToPack.mockClear();
    await userEvent.click(overview);
    await expect(returnToPack).toHaveBeenCalledTimes(1);
  },
};

const openLibrary = fn();

/** A puzzle opened on its own that this app cannot read: More puzzles leads back to the library. */
export const UnreadableOnItsOwn: Story = {
  render: (args) => (
    <ContentGameProvider
      value={{
        id: 'numberlink',
        title: 'Numberlink',
        content: numberlinkPuzzlePacks,
        client: numberlinkGameClient.puzzlePacks,
        catalog: {
          byId: (id) =>
            id === 'numberlink' ? numberlinkPuzzlePacks : undefined,
        },
        section: 'play',
        open: openLibrary,
        back: () => undefined,
      }}
    >
      <StoryPackAttempt
        puzzle={{ ...PUZZLE, pack: null }}
        disabled
        player={
          <NumberlinkPlayer
            definition="{}"
            state={args.state}
            disabled={false}
            onAction={args.onAction}
            context={{ kind: 'standalone', shellOffersWayOn: false }}
          />
        }
      />
    </ContentGameProvider>
  ),
  play: async ({ canvasElement }) => {
    openLibrary.mockClear();
    await userEvent.click(
      await within(canvasElement).findByRole('button', { name: 'More puzzles' })
    );
    await expect(openLibrary).toHaveBeenCalledWith({ kind: 'library' });
  },
};

function movementKey(
  previous: { x: number; y: number },
  current: { x: number; y: number }
): string {
  if (current.x > previous.x) return 'ArrowRight';
  if (current.x < previous.x) return 'ArrowLeft';
  return current.y > previous.y ? 'ArrowDown' : 'ArrowUp';
}

function DrawPathsAttempt(props: {
  puzzle: StoryPackPuzzle;
  args: Parameters<NonNullable<Story['render']>>[0];
  saved?: typeof SOLUTION;
}): JSX.Element {
  const [state, setState] = createSignal(
    progress(untrack(() => props.saved) ?? [])
  );
  const onAction = (action: string) => {
    const next = numberlinkPuzzlePacks.rules.apply(
      props.args.definition,
      state(),
      action
    );
    if (!next.accepted) throw new Error('Story gesture was refused');
    setState(next.state);
  };
  return (
    <StoryPackAttempt
      puzzle={props.puzzle}
      moveTarget={numberlinkPuzzlePacks.moveTarget?.(
        props.args.definition,
        state()
      )}
      complete={numberlinkPuzzlePacks.rules.complete(
        props.args.definition,
        state()
      )}
      figures={figures(props.args.definition, state())}
      player={
        <NumberlinkPlayer
          definition={props.args.definition}
          disabled={props.args.disabled}
          pathPreview={props.args.pathPreview}
          context={props.args.context}
          state={state()}
          onAction={onAction}
        />
      }
    />
  );
}

export const DrawPaths: Story = {
  render: (args) => <DrawPathsAttempt puzzle={PUZZLE} args={args} />,
};

const DENSE_PUZZLE: StoryPackPuzzle = {
  ...PUZZLE,
  title: 'Twenty rows',
  difficulty: 'Hard',
  description: 'Join each pair of numbers across the widest board.',
};

const LONG_LABEL_PUZZLE: StoryPackPuzzle = {
  ...PUZZLE,
  title: 'Three digits',
  description: 'Join each pair of matching numbers and fill every square.',
};

/** Maximum dimensions retain the same real rules and interaction handlers. */
export const DenseBoard: Story = {
  render: (args) => <DrawPathsAttempt puzzle={DENSE_PUZZLE} args={args} />,
  args: { definition: JSON.stringify(DENSE_NUMBERLINK) },
};

/** The densest board with its top ten rows already joined. */
export const DenseBoardHalfDrawn: Story = {
  render: (args) => (
    <DrawPathsAttempt
      puzzle={DENSE_PUZZLE}
      args={args}
      saved={Array.from({ length: 10 }, (_, row) => ({
        pairId: `row-${row}`,
        cells: Array.from({ length: 20 }, (_, x) => ({ x, y: row })),
      }))}
    />
  ),
  args: { definition: JSON.stringify(DENSE_NUMBERLINK) },
};

/** The finished board: every pair joined, every square under a pipe. */
export const SolvedBoard: Story = {
  render: (args) => (
    <DrawPathsAttempt puzzle={PUZZLE} args={args} saved={SOLUTION} />
  ),
};

/** Long matching labels remain meaningful without distinct pair colors. */
export const LongLabels: Story = {
  render: (args) => <DrawPathsAttempt puzzle={LONG_LABEL_PUZZLE} args={args} />,
  args: { definition: JSON.stringify(LONG_LABEL_NUMBERLINK) },
};

/** Complete a fresh attempt using keyboard input and real game rules. */
export const CompleteWithKeyboard: Story = {
  ...DrawPaths,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const first = canvas.getByRole('button', { name: /^A1: endpoint 1/ });
    first.focus();
    await userEvent.keyboard('{Enter}{ArrowRight}{Escape}');
    await expect(
      canvas.getByRole('button', { name: 'B1: empty' })
    ).toBeInTheDocument();
    first.focus();
    await userEvent.keyboard('{Enter}{ArrowRight}{Enter}{Delete}');
    await expect(
      canvas.getByRole('button', { name: 'B1: empty' })
    ).toBeInTheDocument();
    for (const path of SOLUTION) {
      const start = path.cells[0];
      if (!start) throw new Error('Missing path start');
      const coordinate = `${String.fromCharCode(65 + start.x)}${start.y + 1}`;
      canvas
        .getByRole('button', { name: new RegExp(`^${coordinate}:`) })
        .focus();
      await userEvent.keyboard('{Enter}');
      for (let index = 1; index < path.cells.length; index++) {
        const previous = path.cells[index - 1];
        const current = path.cells[index];
        if (!previous || !current) throw new Error('Missing path cell');
        const key = movementKey(previous, current);
        await userEvent.keyboard(`{${key}}`);
      }
      await userEvent.keyboard('{Enter}');
      await expect(
        canvas.getByRole('button', {
          name: new RegExp(`^${coordinate}: endpoint .* connected$`),
        })
      ).toBeInTheDocument();
    }
    await expect(
      canvas.getAllByRole('button', { name: /endpoint .*, connected$/ })
    ).toHaveLength(10);
  },
};

/** Cancel, shorten, redraw and tap-clear a path through pointer input and real rules. */
export const RecoverWithPointer: Story = {
  ...CompleteWithKeyboard,
  play: async ({ canvasElement }) => recoverWithPointer(canvasElement),
};

/** Drawing across another pair's saved path cuts it back, as in Flow Free. */
export const CutThroughWithPointer: Story = {
  ...CompleteWithKeyboard,
  play: async ({ canvasElement }) => cutThroughWithPointer(canvasElement),
};

const TORUS_WARPS_PUZZLE: StoryPackPuzzle = {
  ...PUZZLE,
  title: 'Torus Drift',
  difficulty: 'Medium',
  description:
    'Paths wrap across opposite left/right and top/bottom edges. Connect every pair and fill the board.',
  pack: { title: 'Warps', position: 1, total: 16 },
};

/** Wrap-around torus board where paths exit one edge and re-enter the opposite edge. */
export const WarpsTorus: Story = {
  render: (args) => (
    <DrawPathsAttempt puzzle={TORUS_WARPS_PUZZLE} args={args} />
  ),
  args: {
    definition: 'NL1:1AB2/5/C3C/2D1D/1AB2;wrap=xy',
  },
};

function routeLesson(pack: typeof signals, index: number) {
  const entry = pack.puzzles[index];
  if (!entry) throw new Error('Missing route lesson');
  const puzzle = {
    title: entry.title,
    difficulty: entry.difficulty,
    description: entry.description,
    pack: {
      title: pack.title,
      position: index + 1,
      total: pack.puzzles.length,
    },
  };
  return { definition: entry.definition, puzzle };
}

const westbound = routeLesson(signals, 0);
export const Westbound: Story = {
  args: { definition: westbound.definition },
  render: (args) => <DrawPathsAttempt puzzle={westbound.puzzle} args={args} />,
};

const threeDiamonds = routeLesson(signals, 1);
export const ThreeDiamonds: Story = {
  args: { definition: threeDiamonds.definition },
  render: (args) => (
    <DrawPathsAttempt puzzle={threeDiamonds.puzzle} args={args} />
  ),
};

const doubleJump = routeLesson(seams, 3);
export const DoubleJump: Story = {
  args: { definition: doubleJump.definition },
  render: (args) => <DrawPathsAttempt puzzle={doubleJump.puzzle} args={args} />,
};

const twoLanes = routeLesson(overpasses, 0);
export const TwoLanes: Story = {
  args: { definition: twoLanes.definition },
  render: (args) => <DrawPathsAttempt puzzle={twoLanes.puzzle} args={args} />,
};

const firstSlant = routeLesson(honeycomb, 0);
export const FirstSlant: Story = {
  args: { definition: firstSlant.definition },
  render: (args) => <DrawPathsAttempt puzzle={firstSlant.puzzle} args={args} />,
};

const hourglass = routeLesson(silhouettes, 3);
export const Hourglass: Story = {
  args: { definition: hourglass.definition },
  render: (args) => <DrawPathsAttempt puzzle={hourglass.puzzle} args={args} />,
};

const doubleTransfer = routeLesson(portals, 3);
export const DoubleTransfer: Story = {
  args: { definition: doubleTransfer.definition },
  render: (args) => (
    <DrawPathsAttempt puzzle={doubleTransfer.puzzle} args={args} />
  ),
};
