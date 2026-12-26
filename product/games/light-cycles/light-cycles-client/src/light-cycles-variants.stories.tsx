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
  type LightCyclesRiderCount,
  lightCyclesConfig,
} from '@product/light-cycles-shared/light-cycles-config';
import type { Course } from '@product/light-cycles-shared/light-cycles-course';
import {
  lightCyclesDuelShared,
  lightCyclesQuadShared,
  lightCyclesTrioShared,
} from '@product/light-cycles-shared/light-cycles-game';
import { lightCyclesPositionCodec } from '@product/light-cycles-shared/light-cycles-position';
import {
  initialLightCyclesState,
  type LightCyclesState,
} from '@product/light-cycles-shared/light-cycles-state';
import { createLightCyclesStep } from '@product/light-cycles-shared/light-cycles-step';
import { createMemo, createSignal } from 'solid-js';
import { fn } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { LightCyclesBoardView } from './light-cycles-board-view';
import {
  lightCyclesDuelClient,
  lightCyclesQuadClient,
  lightCyclesTrioClient,
} from './light-cycles-game-client';

function position(
  riders: LightCyclesRiderCount,
  ticks: number,
  course: Course = {}
): string {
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
      { gameId: client.id, presentation },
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

const races = [
  { client: lightCyclesDuelClient, shared: lightCyclesDuelShared, riders: 2 },
  { client: lightCyclesTrioClient, shared: lightCyclesTrioShared, riders: 3 },
  { client: lightCyclesQuadClient, shared: lightCyclesQuadShared, riders: 4 },
] as const;

/** Compare the seven arena layouts with two, three or four riders. */
export const ArenaPicker = {
  render: () => {
    const [race, setRace] = createSignal<(typeof races)[number]>(races[0]);
    const [choices, setChoices] = createSignal<readonly string[]>([]);
    const preview = createMemo(() => {
      const rules = race().shared.registration.rules;
      return choices().reduce(
        (fen, choice) => rules.configuration?.apply(fen, choice) ?? fen,
        rules.initial()
      );
    });
    return (
      <ArenaSetup
        gameId={race().client.id}
        title="Light Cycles"
        goal={
          race().client.presentation.goal?.() ?? 'Outlast the other riders.'
        }
        variants={{
          segments: races.map(({ client }) => ({
            key: client.id,
            label: client.mode?.name ?? client.title,
            players: client.players,
          })),
          get sides() {
            return LIGHT_CYCLES_SEATS[race().riders];
          },
          get local() {
            return race().riders === 2;
          },
          onSelect: (id) => {
            const next = races.find(({ client }) => client.id === id);
            if (next) setRace(next);
          },
        }}
        options={race().client.presentation.frame.options}
        position={preview()}
        choose={(choice) => setChoices((prior) => [...prior, choice])}
      />
    );
  },
} satisfies Story;
