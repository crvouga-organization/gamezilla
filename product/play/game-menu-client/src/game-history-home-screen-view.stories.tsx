import {
  createHistoryControls,
  GameHistoryScreenView,
} from '@product/game-session-client/game-history-screen-view';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { GameHistoryHomeScreenView } from './game-history-home-screen-view';

const meta = {
  id: 'screens-history-home',
  title: 'Screens/Space/History/Home',
  component: GameHistoryHomeScreenView,
  render: (args) => {
    const controls = createHistoryControls();
    return (
      <GameHistoryScreenView
        controls={controls}
        puzzleStats={() => <GameHistoryHomeScreenView onOpen={args.onOpen} />}
        statistics={{ wins: 1, losses: 0, draws: 0 }}
        loading={false}
        records={[
          {
            id: 'latest',
            label: 'By resignation',
            outcome: 'won',
            players: [{ person: '', plainName: '', bot: true, local: false }],
            endedAt: null,
          },
        ]}
        onSelect={fn()}
      />
    );
  },
  tags: ['autodocs'],
  parameters: { appRouter: true },
  args: { onOpen: fn() },
} satisfies Meta<typeof GameHistoryHomeScreenView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Finished games are immediately available alongside puzzle stats. */
export const Hub: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('game-history-record')).toBeVisible();
    await userEvent.click(canvas.getByTestId('game-choice-stats'));
    await expect(args.onOpen).toHaveBeenCalledWith('stats');
  },
};
