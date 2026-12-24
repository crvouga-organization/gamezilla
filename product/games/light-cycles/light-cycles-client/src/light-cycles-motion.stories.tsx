import {
  boardArgs,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { LIGHT_CYCLES_SEATS } from '@product/light-cycles-shared/light-cycles-config';
import { lightCyclesPositionCodec } from '@product/light-cycles-shared/light-cycles-position';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { createMemo } from 'solid-js';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { LightCyclesBoardView } from './light-cycles-board-view';
import {
  lightCyclesDuelClient,
  lightCyclesQuadClient,
  lightCyclesTrioClient,
} from './light-cycles-game-client';
import { lightCyclesMotion } from './light-cycles-motion.example';

type MotionContext = {
  canvasElement: HTMLElement;
  parameters: Readonly<Record<string, unknown>>;
};

function renderMotion(
  count: 2 | 3 | 4,
  args: GameBoardProps,
  context: MotionContext
) {
  const state = lightCyclesMotion(count, context.canvasElement);
  const codec = lightCyclesPositionCodec(count);
  const position = createMemo(() => codec.encode(state()));
  const client =
    count === 2
      ? lightCyclesDuelClient
      : count === 3
        ? lightCyclesTrioClient
        : lightCyclesQuadClient;
  return renderGameTable(
    { gameId: 'light-cycles', presentation: client.presentation },
    LIGHT_CYCLES_SEATS[count],
    {
      ...args,
      get position() {
        return position();
      },
    },
    context
  );
}

const meta = {
  id: 'screens-games-light-cycles-stage-motion',
  title: 'Screens/Space/Boards/Light Cycles/Stage sustained motion',
  component: LightCyclesBoardView,
  render: (args, context) => renderMotion(2, args, context),
  parameters: {
    appRouter: true,
    table: { turns: false, viewer: null } satisfies GameTableStory,
  },
  args: boardArgs('', { simulation: undefined }),
} satisfies Meta<typeof LightCyclesBoardView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A duel with accumulated trails, advanced through the standard virtual-time control. */
export const Duel: Story = {};
/** Three hard bots continue the production simulation through dense paths and round changes. */
export const Trio: Story = {
  render: (args, context) => renderMotion(3, args, context),
};
/** Four hard bots stress all four distinct trail paths and moving heads. */
export const Quad: Story = {
  render: (args, context) => renderMotion(4, args, context),
};
