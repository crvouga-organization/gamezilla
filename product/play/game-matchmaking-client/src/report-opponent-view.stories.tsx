import { explained } from '@platform/ui-semantic-client/semantic-content';
import { expect, fn, screen, userEvent } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { ReportOpponentView } from './report-opponent-view';

const BOB = { id: 'bob', side: 'black', name: 'Bob' } as const;

const meta = {
  id: 'screens-matchmaking-report-opponent',
  title: 'Screens/Space/Matchmaking/Report opponent',
  component: ReportOpponentView,
  tags: ['autodocs'],
  args: {
    visible: true,
    online: true,
    devicePending: false,
    opponents: [BOB],
    onReport: fn(() => Promise.resolve()),
    onClose: fn(),
  },
} satisfies Meta<typeof ReportOpponentView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const OneOpponent: Story = {};

export const WaitingForControl: Story = {
  args: { devicePending: true },
  play: async () => {
    const send = await screen.findByTestId('multiplayer-report-send');
    await expect(send).toBeDisabled();
    await expect(send).toHaveAccessibleDescription(
      'This device needs control of the space to report this match.'
    );
    await expect(screen.getByTestId('multiplayer-report-cancel')).toBeEnabled();
  },
};

export const SeveralOpponents: Story = {
  args: {
    opponents: [
      BOB,
      { id: 'carol', side: 'red', name: 'Carol' },
      { id: 'dave', side: 'blue', name: 'Dave' },
    ],
  },
  play: async () => {
    const send = await screen.findByTestId('multiplayer-report-send');
    await expect(send).toBeDisabled();
    await expect(send).toHaveAccessibleDescription(
      'Choose a player to report.'
    );
  },
};

export const Sent: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByTestId('multiplayer-report-send'));
    await expect(args.onReport).toHaveBeenCalledWith('bob');
    await screen.findByTestId('multiplayer-report-sent');
  },
};

export const TooManyToday: Story = {
  args: {
    onReport: fn(() =>
      Promise.reject(
        explained(
          "You've sent every report you can send today. Try again tomorrow."
        )
      )
    ),
  },
  play: async () => {
    await userEvent.click(await screen.findByTestId('multiplayer-report-send'));
    await screen.findByTestId('multiplayer-report-error');
  },
};

export const Offline: Story = {
  args: { online: false },
  play: async () => {
    const send = await screen.findByTestId('multiplayer-report-send');
    await expect(send).toBeDisabled();
    await expect(send).toHaveAccessibleDescription(
      'Reconnect to report this match.'
    );
  },
};
