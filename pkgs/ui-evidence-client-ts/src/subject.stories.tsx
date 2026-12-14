import { createSignal } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { CountingMatch, PracticeSession } from './game';
import { Observation, ObservedRecords, SampleAction } from './subject';

const meta = {
  id: 'tools-game-observations',
  title: 'Organisms/Inspector/Observation',
  component: Observation,
  tags: ['autodocs'],
} satisfies Meta<typeof Observation>;
export default meta;

/** A keyboard move records the turn and the reset command restores the initial count. */
export const CountTurns: StoryObj = {
  render: () => {
    const [turns, setTurns] = createSignal<number[]>([]);
    return (
      <PracticeSession position="count:0" readOnly={false} guided={false}>
        <Observation subject="route">Counting practice</Observation>
        <CountingMatch
          record={() =>
            setTurns((previous) => [...previous, previous.length + 1])
          }
        />
        <Observation subject="result">
          Turns played {turns().length}
        </Observation>
        <ObservedRecords values={turns()} identify={(turn) => turn} />
        <SampleAction run={() => setTurns([])}>Clear history</SampleAction>
      </PracticeSession>
    );
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const control = await page.findByRole('slider', { name: 'Count' });
    control.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(page.getByText('Turns played 1')).toBeVisible();
    await userEvent.click(page.getByRole('button', { name: 'Clear history' }));
    await expect(page.getByText('Turns played 0')).toBeVisible();
  },
};
