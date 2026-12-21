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
  parameters: STORY_PARAMETERS,
  render: (args) =>
    renderStory({
      shown: 0,
      announcement: { title: 'Choose your private setup.' },
      setup: { status: 'Your private setup is incomplete.', choosing: true },
    })(args),
  args: {
    ...storyArgs(),
    title: 'Battleship',
    stage: 'setup',
    game: { ...STORY_GAME, leave: 'abort', flip: null, moves: null },
  },
} satisfies Meta<typeof MatchmakingScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Choosing: the person's own setup, its two commands and who is ready. */
export const Choosing: Story = {};

/** Chosen: waiting for the other player, with nothing left to arrange. */
export const Waiting: Story = {
  render: (args) =>
    renderStory({
      shown: 0,
      announcement: { title: "Waiting for the other player's setup." },
      setup: { status: 'You are ready. Waiting for the other player.' },
    })(args),
};

/** A watcher sees who is ready, never a setup. */
export const Watching: Story = {
  render: (args) =>
    renderStory({
      shown: 0,
      watching: true,
      announcement: { title: 'Watching multiplayer Battleship.' },
      setup: { status: 'The players are choosing their private setups.' },
    })(args),
  args: {
    game: { ...STORY_GAME, leave: null, draw: 'none', flip: null, moves: null },
  },
};

/** Offline: the setup holds still until the connection returns. */
export const Offline: Story = { args: { online: false } };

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
    await expect(await page.findByLabelText('Sending')).toBeVisible();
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
