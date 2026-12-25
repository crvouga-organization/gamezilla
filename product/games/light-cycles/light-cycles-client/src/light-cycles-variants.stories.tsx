import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  ArenaSetup,
  BOARD_CONTROLS_EXCLUDE,
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import {
  LIGHT_CYCLES_SEATS,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import {
  type Course,
  courseChoice,
} from '@product/light-cycles-shared/light-cycles-course';
import { lightCyclesPositionCodec } from '@product/light-cycles-shared/light-cycles-position';
import {
  initialLightCyclesState,
  type LightCyclesState,
} from '@product/light-cycles-shared/light-cycles-state';
import { createLightCyclesStep } from '@product/light-cycles-shared/light-cycles-step';
import { createSignal } from 'solid-js';
import { fn } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { LightCyclesBoardView } from './light-cycles-board-view';
import { lightCyclesFrame } from './light-cycles-frame';
import {
  lightCyclesDuelClient,
  lightCyclesQuadClient,
} from './light-cycles-game-client';

function position(riders: 2 | 4, ticks: number, course: Course = {}): string {
  const config = lightCyclesConfig();
  const step = createLightCyclesStep(config);
  let state: LightCyclesState = {
    ...initialLightCyclesState(config, LIGHT_CYCLES_SEATS[riders]),
    ...course,
  };
  for (let tick = 1; tick <= ticks; tick++)
    state = step(state, [], {
      tick,
      deltaMs: 1000 / config.tickRate,
      elapsedMs: (tick * 1000) / config.tickRate,
      random: () => 0,
    });
  return lightCyclesPositionCodec(riders).encode(state);
}

function renderMode(riders: 2 | 4) {
  const client = riders === 2 ? lightCyclesDuelClient : lightCyclesQuadClient;
  const presentation = client.presentation;
  return (
    args: GameBoardProps,
    context: { readonly parameters: Readonly<Record<string, unknown>> }
  ) =>
    renderGameTable(
      { gameId: 'light-cycles', presentation: presentation },
      LIGHT_CYCLES_SEATS[riders],
      args,
      context
    );
}

const meta = {
  id: 'screens-games-light-cycles-stage-variants',
  title: 'Screens/Space/Boards/Light Cycles/Stage duel and quad',
  component: LightCyclesBoardView,
  tags: ['autodocs'],
  render: (args, context) => renderMode(2)(args, context),
  parameters: {
    appRouter: true,
    controls: { exclude: [...BOARD_CONTROLS_EXCLUDE] },
    table: { turns: false } satisfies GameTableStory,
  },
  args: boardArgs(position(2, 120), {
    simulation: {
      paused: false,
      stale: false,
      sides: ['white'],
      onInput: fn(),
      onRelease: fn(),
    },
  }),
} satisfies Meta<typeof LightCyclesBoardView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Two riders wait at their own starting cells before the first round. */
export const DuelCountdown: Story = { args: { position: position(2, 0) } };

/** The two-rider game shows its own seats, title and opening trails. */
export const DuelRiding: Story = {};

/** Watching a duel keeps both riders visible without personal steering controls. */
export const DuelWatching: Story = {
  args: { simulation: undefined },
  parameters: { table: { viewer: null } },
};

/** Four riders wait at distinct starting cells, with all four seats visible. */
export const QuadCountdown: Story = {
  render: (args, context) => renderMode(4)(args, context),
  args: { position: position(4, 0) },
};

/** The four-rider game retains the whole arena and all seat labels. */
export const QuadRiding: Story = {
  render: (args, context) => renderMode(4)(args, context),
  args: { position: position(4, 120) },
};

/** A watcher follows all four riders without being offered a steering pad. */
export const QuadWatching: Story = {
  render: (args, context) => renderMode(4)(args, context),
  args: { position: position(4, 120), simulation: undefined },
  parameters: { table: { viewer: null } },
};

/** Labyrinth arena with structured chambers and corridors. */
export const QuadLabyrinth: Story = {
  render: (args, context) => renderMode(4)(args, context),
  args: { position: position(4, 117, { arena: 'labyrinth' }) },
};

/** Warp Portals arena with paired A/B jump pads and torus wrap edges. */
export const QuadWarpPortalsTorus: Story = {
  render: (args, context) => renderMode(4)(args, context),
  args: { position: position(4, 117, { arena: 'portals', torus: true }) },
};

/** Speedway arena with directional turbo boost strips. */
export const QuadSpeedway: Story = {
  render: (args, context) => renderMode(4)(args, context),
  args: { position: position(4, 117, { arena: 'speedway' }) },
};

/** Storm Zone arena with closing perimeter hazard walls. */
export const QuadStormZone: Story = {
  render: (args, context) => renderMode(4)(args, context),
  args: { position: position(4, 210, { arena: 'storm' }) },
};

/** Compare the seven arena layouts before a duel. */
export const ArenaPicker: Story = {
  render: () => {
    const [course, setCourse] = createSignal<Course>({});
    return (
      <ArenaSetup
        gameId="light-cycles"
        title="Light Cycles"
        goal="Outlast the other rider."
        options={lightCyclesFrame(2).options}
        position={position(2, 0, course())}
        choose={(choice) =>
          setCourse(courseChoice(course(), choice) ?? course())
        }
      />
    );
  },
};
