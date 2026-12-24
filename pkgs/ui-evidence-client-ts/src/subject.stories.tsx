import { createSignal } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from 'storybook-solidjs-vite';
import { PracticeSession } from './game';
import { Observation, ObservedRecords, SampleAction } from './subject';

const meta = {
  id: 'tools-game-observations',
  title: 'Organisms/Inspector/Observation',
  component: Observation,
  tags: ['autodocs'],
} satisfies Meta<typeof Observation>;
export default meta;

/** Exercise a counting turn and report when the result should be recorded. */
function CountingMatch(props: { readonly record: () => void }) {
  return (
    <div
      data-testid="multiplayer-game"
      data-game-id="friday-counting"
      data-fen="count:0"
      data-shown-position="count:0"
      data-outcome="ongoing"
      data-can-move="true"
    >
      <div data-testid="multiplayer-seat-near" data-side="black">
        <span data-testid="multiplayer-colour">Second side</span>
      </div>
      <div data-testid="multiplayer-board">
        <input
          aria-label="Count"
          class="min-h-11"
          type="range"
          min="0"
          max="1"
          step="0.1"
          data-testid="multiplayer-board-black-control"
          onInput={props.record}
        />
      </div>
    </div>
  );
}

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
