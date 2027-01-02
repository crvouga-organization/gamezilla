import { expectWaitShown } from '@platform/ui-semantic-client/testing/examples';
import { FLEET_STORY } from '@product/game-session-client/game-session-setup-board.example';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { MatchmakingScreenView } from './matchmaking-screen-view';
import {
  renderStory,
  STORY_GAME,
  STORY_PARAMETERS,
  storyArgs,
} from './matchmaking-screen-view.example';

const meta = {
  id: 'screens-matchmaking-private-setup',
  title: 'Screens/Space/Matchmaking/Private setup',
  component: MatchmakingScreenView,
  tags: ['autodocs'],
  parameters: { ...STORY_PARAMETERS, ...FLEET_STORY.parameters },
  render: (args) => renderStory({ shown: 0, setup: 'choosing' })(args),
  args: {
    ...storyArgs(),
    title: FLEET_STORY.title,
    goal: FLEET_STORY.goal,
    stage: 'setup',
    game: { ...STORY_GAME, leave: 'abort', flip: null, moves: null },
  },
} satisfies Meta<typeof MatchmakingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Choosing: the person's own setup, its two commands and who is ready. */
export const Choosing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const board = await canvas.findByTestId('multiplayer-setup-grid');
    await expect(board).toBeVisible();
    await expect(board).toHaveAttribute('data-battleship-surface', 'fleet');
    await expect(within(board).getAllByRole('button')).toHaveLength(100);
    await expect(canvas.getByLabelText('B2: Carrier')).toBeVisible();
    const cell = canvas
      .getByLabelText('A1: open water')
      .getBoundingClientRect();
    await expect(Math.min(cell.width, cell.height)).toBeGreaterThanOrEqual(24);
    await expect(canvas.getByTestId('multiplayer-setup-choose')).toBeDisabled();
    await expect(canvas.queryByTestId('game-session-board')).toBeNull();
    for (const side of ['white', 'black']) {
      const chip = canvas.getByTestId(`multiplayer-setup-readiness-${side}`);
      const label = chip.firstElementChild;
      if (!label) throw new Error('Missing readiness label');
      await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    }
  },
};

/** Chosen: waiting for the other player, with nothing left to arrange. */
export const Waiting: Story = {
  render: (args) => renderStory({ shown: 0, setup: 'waiting' })(args),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText('F5: Destroyer')).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    await expect(canvas.queryByTestId('multiplayer-setup-choose')).toBeNull();
  },
};

/** A watcher sees who is ready, never a setup. */
export const Watching: Story = {
  render: (args) => renderStory({ shown: 0, setup: 'watching' })(args),
  args: {
    game: { ...STORY_GAME, leave: null, draw: 'none', flip: null, moves: null },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const board = await canvas.findByLabelText('Fleet positions hidden');
    await expect(within(board).getAllByLabelText(/open water/)).toHaveLength(
      100
    );
    await expect(canvas.queryByTestId('multiplayer-setup')).toBeNull();
    await expect(canvas.queryByTestId('multiplayer-setup-random')).toBeNull();
    await expect(canvas.queryByTestId('multiplayer-setup-choose')).toBeNull();
    const focus = await canvas.findByTestId('space-focus-board');
    await userEvent.click(focus);
    await expect(focus).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(focus);
    await expect(focus).toHaveAttribute('aria-pressed', 'false');
  },
};

/** Offline: the setup holds still until the connection returns. */
export const Offline: Story = {
  args: { online: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByLabelText('A1: open water')
    ).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.getByTestId('multiplayer-setup-random')).toBeDisabled();
    await expect(canvas.getByTestId('multiplayer-setup-choose')).toBeDisabled();
  },
};

/** The game's commands are one press away while setups are chosen. */
export const OpenCommands: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByTestId('multiplayer-open-commands')
    );
    await expect(await canvas.findByTestId('multiplayer-abort')).toBeVisible();
  },
};

async function openMenu(canvasElement: HTMLElement) {
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(await page.findByTestId('multiplayer-open-commands'));
  return page;
}

/** A draw offer on its way from the menu: the row shows it going and cannot be pressed twice. */
export const SendingDrawOffer: Story = {
  args: {
    commands: {
      ...storyArgs().commands,
      offerDraw: fn(() => new Promise<void>(() => undefined)),
    },
  },
  play: async ({ args, canvasElement }) => {
    const page = await openMenu(canvasElement);
    await userEvent.click(await page.findByTestId('multiplayer-offer-draw'));
    await expect(args.commands.offerDraw).toHaveBeenCalled();
    await expectWaitShown(await page.findByLabelText('Sending'));
  },
};

/** The menu after a draw was offered: the offer waits for the opponent's answer. */
export const DrawOfferWaiting: Story = {
  args: {
    game: {
      ...STORY_GAME,
      leave: 'abort',
      flip: null,
      moves: null,
      draw: 'offered',
    },
  },
  play: async ({ canvasElement }) => {
    const page = await openMenu(canvasElement);
    await expect(
      await page.findByTestId('multiplayer-draw-offered-row')
    ).toHaveTextContent('Waiting for your opponent to answer.');
  },
};
