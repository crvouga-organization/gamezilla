import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { TWO_PLAYER_SIDES } from '@platform/turn-game-shared/game-rules';
import { advanceStoryTime } from '@platform/ui-semantic-client/testing/examples';
import {
  decodeBattleshipPosition,
  encodeBattleshipPosition,
} from '@product/battleship-shared/battleship-position';
import {
  battleshipRules,
  resolveBattleshipShot,
} from '@product/battleship-shared/battleship-rules';
import {
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { createSignal, merge, untrack } from 'solid-js';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { BattleshipBoard } from './battleship-board';
import { battleshipPresentation } from './battleship-presentation';
import {
  after,
  BLUE_FLEET,
  BLUE_VICTORY,
  FLEETS,
  RED_FLEET,
  recorded,
  VOLLEYS,
} from './battleship-setup-placement.example';
import {
  aimCell,
  assertTargetViewport,
  assertWholeBoardAim,
  correctAim,
  outlastLockOn,
} from './battleship-targeting.example';

function renderSending(
  args: GameBoardProps,
  context: { readonly parameters: Readonly<Record<string, unknown>> }
) {
  const [sending, setSending] = createSignal(false);
  const board = merge(args, {
    get interactive() {
      return args.interactive && !sending();
    },
    onAction: (cell: string) => {
      args.onAction(cell);
      setSending(true);
    },
  });
  const table = context.parameters['table'] ?? {};
  return renderGameTable(
    { gameId: 'battleship', presentation: battleshipPresentation },
    TWO_PLAYER_SIDES,
    board,
    {
      parameters: {
        ...context.parameters,
        table: {
          ...table,
          get sending() {
            return sending();
          },
        } satisfies GameTableStory,
      },
    }
  );
}

const meta = {
  id: 'screens-games-battleship-board',
  title: 'Screens/Space/Boards/Battleship/Board',
  component: BattleshipBoard,
  tags: ['autodocs'],
  render: renderSending,
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
    table: { turn: 'white' } satisfies GameTableStory,
  },
  args: boardArgs(after([]), { interactive: true, setup: BLUE_FLEET }),
} satisfies Meta<typeof BattleshipBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The first shot: Blue fires first, so the targeting waters open at once. */
export const Opening: Story = {};

/** Mid-game on Blue's turn: a sunk destroyer, hits and misses on both boards. */
export const YourTurn: Story = {
  play: async ({ canvasElement }) => {
    await assertWholeBoardAim(canvasElement);
    const view = canvasElement.ownerDocument.defaultView;
    if (!view || view.innerWidth >= 368 || view.innerHeight < 568) return;
    const canvas = within(canvasElement);
    const guide = canvas.getByRole('button', { name: 'Show likely spots' });
    const target = canvas.getByTestId('game-session-board-view-target');
    await assertTargetViewport(canvasElement, [
      target,
      guide,
      canvas.getByTestId('game-session-resign'),
    ]);
    await expect(target.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      32
    );
    await expect(guide.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44
    );
  },
  args: { position: after(VOLLEYS) },
  parameters: {
    table: { moves: recorded(after(VOLLEYS)) } satisfies GameTableStory,
  },
};

/** Red is firing: Blue's own fleet shows, with the shots that hit it. */
export const WaitingForOpponent: Story = {
  args: { position: after(VOLLEYS.slice(0, -1)), interactive: false },
  parameters: {
    table: {
      turn: 'black',
      moves: recorded(after(VOLLEYS.slice(0, -1))),
    } satisfies GameTableStory,
  },
};

/** On Red's turn a tap holds Blue's next shot, named in the row under the board. */
export const QueuedShot: Story = {
  ...WaitingForOpponent,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const targeting = canvas.queryByRole('radio', { name: 'Targeting' });
    if (targeting) await userEvent.click(targeting);
    await userEvent.click(
      await canvas.findByTestId('game-session-board-target-e6')
    );
    await expect(
      await canvas.findByText(/E6 is queued for your turn/)
    ).toBeVisible();
  },
};

/** A watcher sees both waters as public shots, named by fleet, and no ships. */
export const Watching: Story = {
  args: { position: after(VOLLEYS), interactive: false, setup: null },
  parameters: {
    table: {
      viewer: null,
      turn: 'white',
      moves: recorded(after(VOLLEYS)),
    } satisfies GameTableStory,
  },
};

/**
 * Red has just sunk Blue's destroyer, the longest turn line a phone shows,
 * and it is Blue's turn: the line stays on one row over the board, and the
 * own seat still fits before any scroll.
 */
export const SunkByRival: Story = {
  args: { position: after(['j1', 'a9', 'j3', 'b9']) },
  parameters: {
    table: {
      turn: 'white',
      moves: recorded(after(['j1', 'a9', 'j3', 'b9'])),
    } satisfies GameTableStory,
  },
  play: async ({ canvasElement }) => assertWholeBoardAim(canvasElement),
};

/** Blue sinks the whole Red fleet and is told so. */
export const Won: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByTestId('game-session-board-view-panels')
    ).toHaveAttribute('data-selected', 'target');
  },
  args: { position: after(BLUE_VICTORY), interactive: false },
  parameters: {
    table: {
      ending: { winner: 'white', reason: 'fleet sunk' },
      moves: recorded(after(BLUE_VICTORY)),
    } satisfies GameTableStory,
  },
};

/** The same victory against a bot: the result, the board and the buttons share the screen of a phone. */
export const WonAgainstABot: Story = {
  args: { position: after(BLUE_VICTORY), interactive: false },
  parameters: {
    table: {
      mode: 'vs-bot',
      ending: { winner: 'white', reason: 'fleet sunk' },
      moves: recorded(after(BLUE_VICTORY)),
    } satisfies GameTableStory,
  },
};

/** Red's side of the same game: its whole fleet is sunk. */
export const Lost: Story = {
  args: {
    position: after(BLUE_VICTORY),
    interactive: false,
    orientation: 'black',
    setup: RED_FLEET,
  },
  parameters: {
    table: {
      ending: { winner: 'white', reason: 'fleet sunk' },
      moves: recorded(after(BLUE_VICTORY)),
    } satisfies GameTableStory,
  },
};

async function assertShotOutcome(
  canvasElement: HTMLElement,
  target: string,
  outcome: string,
  wins: boolean
): Promise<void> {
  const canvas = within(canvasElement);
  const cell = () => canvas.getByTestId(`game-session-board-target-${target}`);
  await waitFor(() => expect(cell()).toHaveAccessibleName(outcome));
  await expect(cell()).toHaveAttribute('aria-disabled', 'true');
  await userEvent.click(cell());
  await expect(cell()).toHaveAccessibleName(outcome);
  if (wins) {
    advanceStoryTime(canvasElement, 600);
    await expect(
      await canvas.findByText('You won', { exact: true })
    ).toBeVisible();
  }
  await expect(
    canvas.getByTestId('game-session-board-target-e6')
  ).toHaveAccessibleName(wins ? 'E6: open water' : 'Queue a shot at E6');
}

function shotJourney(
  cells: readonly string[],
  target: string,
  outcome: string,
  wins = false
): Story {
  return {
    render: (args, context) => {
      const [moves, setMoves] = createSignal([...cells]);
      const [fired, setFired] = createSignal(false);
      const board = merge(args, {
        get position() {
          return after(moves());
        },
        get interactive() {
          return !fired();
        },
        onAction: (cell: string) => {
          if (fired()) return;
          setMoves([...moves(), cell]);
          setFired(true);
        },
      });
      return renderGameTable(
        { gameId: 'battleship', presentation: battleshipPresentation },
        TWO_PLAYER_SIDES,
        board,
        {
          parameters: {
            ...context.parameters,
            table: {
              get turn() {
                return fired() ? 'black' : 'white';
              },
              get moves() {
                return recorded(after(moves()));
              },
              get ending() {
                return fired() && wins
                  ? { winner: 'white' as const, reason: 'fleet sunk' }
                  : undefined;
              },
            } satisfies GameTableStory,
          },
        }
      );
    },
    play: async ({ canvasElement }) => {
      await assertWholeBoardAim(canvasElement);
      const aim = aimCell(canvasElement, target);
      await assertTargetViewport(canvasElement, [aim]);
      await userEvent.click(aim);
      outlastLockOn(canvasElement);
      await assertShotOutcome(canvasElement, target, outcome, wins);
    },
  };
}

/** A miss stays visible and, on Red's turn, the player can only queue their next shot. */
export const FireAShot: Story = {
  ...shotJourney(VOLLEYS, 'e5', 'E5: miss, latest shot'),
};

export const HitAShip: Story = {
  ...shotJourney([], 'f10', 'F10: hit, latest shot'),
};

/** The second hit reveals the destroyer as sunk using the real shot resolver. */
export const SinkAShip: Story = {
  ...shotJourney(['f10', 'a2'], 'g10', 'G10: hit, sunk Destroyer, latest shot'),
};

/** The final shot reaches the result through the same resolver as all other shots. */
export const SinkTheFleet: Story = {
  ...shotJourney(
    BLUE_VICTORY.slice(0, -1),
    'g10',
    'G10: hit, sunk Destroyer, latest shot',
    true
  ),
};

export const CorrectedAim: Story = {
  play: async ({ canvasElement }) => correctAim(canvasElement),
};

export const CorrectTargetBeforeFiring: Story = {
  ...shotJourney([], 'j10', 'J10: miss, latest shot'),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await correctAim(canvasElement);
    await userEvent.click(aimCell(canvasElement, 'j10'));
    await expect(
      canvas.getByTestId('game-session-board-hint')
    ).toHaveTextContent('Tap a cell to fire');
    await userEvent.click(aimCell(canvasElement, 'j10'));
    outlastLockOn(canvasElement);
    await waitFor(() =>
      expect(
        canvas.getByTestId('game-session-board-target-j10')
      ).toHaveAccessibleName('J10: miss, latest shot')
    );
  },
};

/** The lock-on hands J10 to the frame, which sends it as the app does. */
export const PendingShot: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(aimCell(canvasElement, 'j10'));
    outlastLockOn(canvasElement);
    await expect(
      await canvas.findByTestId('game-session-board-firing')
    ).toHaveTextContent('Firing at J10');
    await expect(canvasElement).not.toHaveTextContent('Shots so far');
    await expect(canvas.getByTestId('game-session-status')).toHaveTextContent(
      'Sending choice…'
    );
  },
};

export const Salvo: Story = {
  args: { position: encodeBattleshipPosition([], 'salvo') },
  render(args) {
    const [position, setPosition] = createSignal(untrack(() => args.position));
    const state = () => decodeBattleshipPosition(position());
    const board = merge(args, {
      get position() {
        return position();
      },
      get interactive() {
        return state().turn === 'white' && !state().winner;
      },
      onAction: (proposal: string) => {
        const action = resolveBattleshipShot(position(), proposal, FLEETS);
        if (!action) return;
        const next = battleshipRules.play(
          position(),
          action,
          '',
          state().actions
        );
        if (next) setPosition(next.position);
      },
    });
    return renderGameTable(
      { gameId: 'battleship', presentation: battleshipPresentation },
      TWO_PLAYER_SIDES,
      board,
      {
        parameters: {
          table: {
            get moves() {
              return recorded(position());
            },
            get turn() {
              return state().turn;
            },
            seatedMoves: false,
          } satisfies GameTableStory,
        },
      }
    );
  },
};

export const Arcade: Story = {
  ...Salvo,
  args: { position: encodeBattleshipPosition([], 'combo') },
};

/** Every salvo target chosen: the count is complete and Fire salvo is live. */
export const SalvoArmed: Story = {
  ...Salvo,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const cell of ['b2', 'd4', 'f6', 'h8', 'j10'])
      await userEvent.click(
        await canvas.findByTestId(`game-session-board-target-${cell}`)
      );
    await expect(
      canvas.getByTestId('game-session-board-salvo-status')
    ).toHaveTextContent('5 of 5 targets armed. Ready to fire.');
    await expect(
      canvas.getByTestId('game-session-board-salvo-fire')
    ).toBeEnabled();
  },
};

export const NoTouch: Story = {
  ...Salvo,
  args: { position: encodeBattleshipPosition([], 'salvo-notouch') },
};

/** Mid-game against a bot with the live companion banner visible above the board. */
export const VsBot: Story = {
  render: (args, context) => {
    const [moves, setMoves] = createSignal([...VOLLEYS]);
    const [fired, setFired] = createSignal(false);
    const board = merge(args, {
      get position() {
        return after(moves());
      },
      get interactive() {
        return !fired();
      },
      onAction: (cell: string) => {
        if (fired()) return;
        setMoves([...moves(), cell]);
        setFired(true);
      },
    });
    return renderGameTable(
      { gameId: 'battleship', presentation: battleshipPresentation },
      TWO_PLAYER_SIDES,
      board,
      {
        parameters: {
          ...context.parameters,
          table: {
            mode: 'vs-bot',
            companion: {
              line: {
                message:
                  'The shortest ship left needs 2 squares in a row. Skip smaller gaps.',
                mood: 'thinking',
              },
              canHint: true,
              onHint: () => undefined,
            },
            get turn() {
              return fired() ? 'black' : 'white';
            },
            get moves() {
              return recorded(after(moves()));
            },
          } satisfies GameTableStory,
        },
      }
    );
  },
};

export const Radar: Story = {
  ...Arcade,
  async play({ canvasElement }) {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Radar 3×3' })
    );
    await userEvent.click(canvas.getByTestId('game-session-board-target-g2'));
    advanceStoryTime(canvasElement, 1050);
    await expect(
      await canvas.findByText(/Radar at G2 · Ships in 3 of 9/)
    ).toBeVisible();
    await expect(
      canvas.queryByRole('button', { name: 'Radar 3×3' })
    ).toBeNull();
  },
};

export const PowerUpDrops: Story = {
  ...Salvo,
  args: {
    position: encodeBattleshipPosition(
      ['drops/single/a1:miss?c4', 'drops/single/a2:miss?f4'],
      'drops'
    ),
  },
};

const isolatedCorner = after([...VOLLEYS, 'b1', 'j10', 'a2', 'j9']);

/** Larger dots mark stronger targets. Two misses leave A1 too small for any remaining ship. */
export const LikelySpots: Story = {
  args: { position: isolatedCorner },
  parameters: {
    table: { moves: recorded(isolatedCorner) } satisfies GameTableStory,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Show likely spots' })
    );
    await expect(
      canvas.getByRole('button', { name: 'Hide likely spots' })
    ).toBeVisible();
    await expect(
      canvas.getByTestId('game-session-board-target-e6')
    ).toHaveAccessibleName(/likely ship spot, level [1-4] of 4/);
    await expect(
      canvas.getByTestId('game-session-board-target-a1')
    ).toHaveAccessibleName(/no remaining ship fits here/);
  },
};
