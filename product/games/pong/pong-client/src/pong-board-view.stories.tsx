import type {
  GameBoardProps,
  GameSimulationControls,
} from '@platform/turn-game-shared/game-presentation';
import {
  type GameSide,
  TWO_PLAYER_SIDES,
} from '@platform/turn-game-shared/game-rules';
import { PracticeJourney } from '@product/game-menu-client/game-menu-catalog.example';
import { GamePreferencesDevice } from '@product/game-menu-client/game-preferences-device';
import {
  ArenaSetup,
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { pongConfig } from '@product/pong-shared/pong-config';
import { pongPositionCodec } from '@product/pong-shared/pong-game';
import {
  initialPongState,
  type PongState,
  parsePongInput,
} from '@product/pong-shared/pong-state';
import { createPongStep } from '@product/pong-shared/pong-step';
import { configurePong } from '@product/pong-shared/pong-variant';
import { createSignal } from 'solid-js';
import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PongBoardView } from './pong-board-view';
import { pongBoardOf, pongFrame } from './pong-frame';
import { pongGameClient } from './pong-game-client';
import { PongJourney } from './pong-journey.example';
import { PongLiveRally } from './pong-live-rally.example';
import { courtNames, dragSensitivity, serveBanner } from './pong-preferences';
import { PongRetryTable, playPrivateReturn } from './pong-return-stage.example';

function court(ticks: number): string {
  const config = pongConfig({ targetScore: 3 });
  const step = createPongStep(config);
  let state: PongState = initialPongState(config, () => 0);
  for (let tick = 1; tick <= ticks; tick++)
    state = step(state, [], {
      tick,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: (tick * 1000) / config.tickRate,
      random: () => 0.3,
    });
  return pongPositionCodec.encode(state);
}

const MAX_RALLY_TICKS = 100_000;

function sharedLivesSpent(): string {
  const config = pongConfig({ targetScore: 3 });
  const step = createPongStep(config);
  let state = configurePong(
    initialPongState(config, () => 0),
    'scoring=survival'
  );
  if (state === null) throw new Error('Endless rally is not configurable');
  for (let tick = 1; tick <= MAX_RALLY_TICKS; tick++) {
    if (state.phase === 'completed') return pongPositionCodec.encode(state);
    state = step(state, [], {
      tick,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: (tick * 1000) / config.tickRate,
      random: () => 0.3,
    });
  }
  throw new Error('The endless rally never ran out of lives');
}

function playing(
  sides: readonly GameSide[],
  overrides: Partial<GameSimulationControls> = {}
): GameSimulationControls {
  return {
    paused: false,
    stale: false,
    sides,
    onInput: fn(),
    onRelease: fn(),
    ...overrides,
  };
}

const presentation = {
  ...pongGameClient.presentation,
  frame: {
    ...pongGameClient.presentation.frame,
    createBoard: pongBoardOf(PongBoardView),
  },
};

const meta = {
  id: 'screens-games-pong-stage',
  title: 'Screens/Space/Boards/Pong/Stage',
  component: PongBoardView,
  tags: ['autodocs'],
  render: (args, context) =>
    renderGameTable(
      { gameId: 'pong', presentation: presentation },
      TWO_PLAYER_SIDES,
      args,
      context
    ),
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
    table: { turns: false } satisfies GameTableStory,
  },
  args: boardArgs(court(220), { simulation: playing(['white']) }),
} satisfies Meta<typeof PongBoardView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Before the first serve: the court counts down. */
export const Countdown: Story = {
  args: { position: court(0) },
  play: courtFeedbackGeometry,
};

/** A rally under way: the person moves the left paddle by keys, drag or slider. */
export const Rally: Story = {};

/** Right has scored; the next serve counts down with the new score. */
export const ServeAfterPoint: Story = { args: { position: court(300) } };

/** Right leads by two, one point from the win. */
export const MatchPoint: Story = { args: { position: court(440) } };

/** A player is away: play pauses and the controls wait. */
export const Paused: Story = {
  args: { simulation: playing(['white'], { paused: true }) },
  play: courtFeedbackGeometry,
};

/** The connection dropped: the controls resume when the game returns. */
export const Reconnecting: Story = {
  args: { simulation: playing(['white'], { stale: true }) },
  play: courtFeedbackGeometry,
};

/** Two people on one device: a slider for each paddle. */
export const TwoPlayersOnOneDevice: Story = {
  args: { simulation: playing(['white', 'black']) },
  play: courtFeedbackGeometry,
};

/** With the serve banner hidden and names off, the court shows only the points and the play. */
export const QuietCourt: Story = {
  args: { position: court(300) },
  decorators: [
    (Story) => (
      <GamePreferencesDevice
        saved={[
          [serveBanner, 'off'],
          [courtNames, false],
          [dragSensitivity, 'high'],
        ]}
      >
        <Story />
      </GamePreferencesDevice>
    ),
  ],
};

/** A watcher sees the court and no controls. */
export const Watching: Story = {
  args: { simulation: undefined },
  parameters: { table: { viewer: null } },
};

/** Right reached three points: the court says who won and the controls stop. */
export const Finished: Story = {
  args: { position: court(543), simulation: playing(['white']) },
  decorators: [
    (Story) => (
      <PracticeJourney game={pongGameClient}>
        <Story />
      </PracticeJourney>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByTestId('game-result-close'));
    const drill = () =>
      canvas.findByRole('button', { name: 'Practice angled returns' });
    await userEvent.click(await drill());
    const board = await canvas.findByTestId('practice-board');
    await fireEvent.keyDown(board, { key: 'ArrowDown' });
    await fireEvent.keyUp(board, { key: 'ArrowDown' });
    await expect(await canvas.findByTestId('practice-next')).toBeEnabled();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Back to results' })
    );
    await expect(page.queryByTestId('game-result-close')).toBeNull();
    await expect(await drill()).toHaveFocus();
    await expect(
      canvas.getByTestId('game-session-board-status')
    ).toHaveTextContent('Final score 0–3');
  },
  parameters: {
    table: {
      ending: { winner: 'black', reason: 'score target' },
    } satisfies GameTableStory,
  },
};

export const RetryLastMissedReturn: Story = {
  render: () => <PongRetryTable game={presentation} />,
  play: playPrivateReturn,
};

/** An endless rally that ran out of shared lives: nobody won, so the board gives way to the rally's figures. */
export const EndlessRallyOver: Story = {
  args: { position: sharedLivesSpent(), simulation: playing(['white']) },
  parameters: {
    table: {
      ending: { winner: 'draw', reason: 'shared lives exhausted' },
    } satisfies GameTableStory,
  },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByRole('heading', {
        name: 'Endless rally',
      })
    ).toBeVisible();
  },
};

/** An unreadable court offers a single way back to Spaces. */
export const Unreadable: Story = {
  args: { position: 'pong:not-a-position', simulation: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = within(canvas.getByRole('alert'));
    await expect(alert.queryByRole('button', { name: 'Try again' })).toBeNull();
    const exit = alert.getByRole('button', { name: 'Back to Spaces' });
    const bounds = exit.getBoundingClientRect();
    await expect(bounds.top).toBeGreaterThanOrEqual(0);
    await expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
    await expect(bounds.height).toBeGreaterThanOrEqual(32);
  },
};

/** Keyboard input advances the real fixed-step mechanics and repaints the paddle. */
export const PaddleMovement: Story = {
  render: (args, context) => {
    const config = pongConfig();
    const step = createPongStep(config);
    const [state, setState] = createSignal(
      initialPongState(config, () => 0),
      {
        ownedWrite: true,
      }
    );
    let tick = 0;
    const simulation = playing(args.simulation?.sides ?? ['white'], {
      onInput: (side, value) => {
        const input = parsePongInput(value);
        if (!input) throw new Error('Invalid paddle input');
        tick += 1;
        setState(
          step(
            state(),
            [
              {
                tick,
                sequence: tick,
                playerId: side === 'white' ? 'left' : 'right',
                value: input,
              },
            ],
            {
              tick,
              deltaMs: 1000 / config.tickRate,
              elapsedMs: (tick * 1000) / config.tickRate,
              random: () => 0,
            }
          )
        );
      },
    });
    return renderGameTable(
      { gameId: 'pong', presentation: presentation },
      TWO_PLAYER_SIDES,
      {
        ...args,
        simulation,
        get position() {
          return pongPositionCodec.encode(state());
        },
      },
      context
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const court = canvas.getByRole('application', { name: 'Pong court' });
    const paddle = canvasElement.querySelector('rect[data-controlled="true"]');
    if (!paddle) throw new Error('Missing controlled paddle');
    const before = Number(paddle.getAttribute('y'));
    const key = paddle.getAttribute('data-side') === 'first' ? 'w' : 'ArrowUp';
    await fireEvent.keyDown(court, { key });
    await expect(
      Number(
        canvasElement
          .querySelector('rect[data-controlled="true"]')
          ?.getAttribute('y')
      )
    ).toBeLessThan(before);
    await fireEvent.keyUp(court, { key });
  },
};

/**
 * The same production mechanics with the right paddle controlled, by the
 * person seated on the right: their seat carries the right paddle's colour.
 */
export const RightPaddleMovement: Story = {
  ...PaddleMovement,
  args: { simulation: playing(['black']) },
  parameters: { table: { viewer: 'black' } satisfies GameTableStory },
};

/** Both paddles update independently for native simultaneous touch evidence. */
export const SharedPaddleMovement: Story = {
  ...PaddleMovement,
  args: { simulation: playing(['white', 'black']) },
};

/**
 * A rally in real time: the court holds a fixed mid-rally frame until the
 * first paddle input, then the product mechanics run at the game's tick rate,
 * so responsiveness is measured while the ball is moving.
 */
export const LiveRally = {
  render: (
    args: GameBoardProps,
    context: Parameters<typeof renderGameTable>[3]
  ) => (
    <PongLiveRally sides={args.simulation?.sides ?? ['white']}>
      {(position, simulation, checkpoint) =>
        renderGameTable(
          { gameId: 'pong', presentation: presentation },
          TWO_PLAYER_SIDES,
          {
            ...args,
            simulation,
            get position() {
              return checkpoint();
            },
            get livePosition() {
              return position();
            },
          },
          context
        )
      }
    </PongLiveRally>
  ),
} satisfies Story;

function demo(
  choices: readonly string[],
  botSides: readonly ('left' | 'right')[] = ['left', 'right']
): Story {
  return {
    render: (
      args: GameBoardProps,
      context: Parameters<typeof renderGameTable>[3]
    ) => (
      <PongLiveRally
        sides={['white']}
        choices={choices}
        botSides={botSides}
        autoStart
      >
        {(position, simulation, checkpoint) =>
          renderGameTable(
            { gameId: 'pong', presentation: presentation },
            TWO_PLAYER_SIDES,
            {
              ...args,
              simulation,
              get position() {
                return checkpoint();
              },
              get livePosition() {
                return position();
              },
            },
            context
          )
        }
      </PongLiveRally>
    ),
  };
}
export const PinballArena: Story = {
  ...demo(['arena=bumpers', 'returns=spin']),
};
export const PortalArena: Story = { ...demo(['arena=portals', 'pace=turbo']) };
export const MovingBarriersArena: Story = {
  ...demo(['arena=barriers', 'returns=hyper']),
};
export const VortexSurvivalArena: Story = {
  ...demo(['arena=vortex', 'scoring=survival', 'paddle=large']),
};
export const ArcadeMayhem: Story = {
  ...demo(['powers=mayhem', 'pace=turbo', 'acceleration=fast']),
};
export const ArcadeRecap: Story = {
  ...demo(['powers=standard', '1'], []),
  play: async ({ canvasElement }) => {
    const court = within(canvasElement).getByRole('application');
    const status = await within(court).findByText(
      /Last rally/,
      {},
      { timeout: 10000 }
    );
    await expect(status).toHaveTextContent('100% serve wins (1/1)');
    const recap = within(canvasElement).getByText(/Pickups 1/);
    await expect(recap).toHaveTextContent('Peak 480');
  },
};
export const SmashRally: Story = {
  ...demo([
    'training=unbeatable',
    'returns=hyper',
    'pace=turbo',
    'acceleration=fast',
    'paddle=large',
  ]),
};
export const ReturnScoreAndReconnect: Story = {
  render: (args, context) => (
    <PongJourney>
      {(position, simulation) =>
        renderGameTable(
          { gameId: 'pong', presentation: presentation },
          TWO_PLAYER_SIDES,
          {
            ...args,
            simulation,
            get position() {
              return position();
            },
          },
          context
        )
      }
    </PongJourney>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const court = canvas.getByRole('application', { name: 'Pong court' });
    const paddle = () =>
      canvasElement.querySelector(
        'rect[data-side="first"][data-controlled="true"]'
      );
    const y = () => Number(paddle()?.getAttribute('y'));
    const before = y();
    await fireEvent.keyDown(court, { key: 'ArrowUp' });
    await fireEvent.keyUp(court, { key: 'ArrowUp' });
    await expect(y()).toBeLessThan(before);
    await expect(canvas.getByTestId('pong-journey-returns')).toHaveTextContent(
      '1 returns'
    );
    await fireEvent.click(canvas.getByRole('button', { name: /^Disconnect$/ }));
    const stopped = y();
    await fireEvent.keyDown(court, { key: 'ArrowDown' });
    await expect(y()).toBe(stopped);
    await expect(court).toHaveAttribute('data-interactive', 'false');
    await fireEvent.click(
      canvas.getByRole('button', { name: 'Restore connection' })
    );
    await expect(court).toHaveAttribute('data-interactive', 'true');
    await fireEvent.keyDown(court, { key: 'ArrowDown' });
    await fireEvent.keyUp(court, { key: 'ArrowDown' });
    await expect(y()).toBeGreaterThan(stopped);
    await fireEvent.click(
      canvas.getByRole('button', { name: 'Advance three seconds' })
    );
    await expect(canvas.getByTestId('pong-journey-points')).toHaveTextContent(
      '1 points'
    );
    await expect(
      canvas.getByText('Left 1', { exact: true })
    ).toBeInTheDocument();
  },
};

async function courtFeedbackGeometry({
  canvasElement,
}: {
  canvasElement: HTMLElement;
}) {
  const court = within(canvasElement).getByRole('application');
  const bounds = court.getBoundingClientRect();
  await expect(bounds.top).toBeGreaterThanOrEqual(0);
  await expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
  const cues = court.querySelectorAll(
    '[role="status"], [data-testid$="-gesture"]'
  );
  for (const cue of cues) {
    const rect = cue.getBoundingClientRect();
    await expect(rect.width).toBeGreaterThan(0);
    await expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    await expect(rect.right).toBeLessThanOrEqual(bounds.right);
    await expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
    await expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
  }
}

/** Pick a court before starting a match. */
export const CourtPicker: Story = {
  render: () => {
    const [state, setState] = createSignal(
      initialPongState(pongConfig(), () => 0)
    );
    return (
      <ArenaSetup
        gameId="pong"
        title="Pong"
        goal="Get the ball past your opponent."
        options={pongFrame.options}
        position={pongPositionCodec.encode(state())}
        choose={(choice) => setState(configurePong(state(), choice) ?? state())}
      />
    );
  },
};
