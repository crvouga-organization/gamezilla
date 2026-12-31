import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { WordTilesBoard } from '@product/word-tiles-client/word-tiles-board';
import {
  encodePosition,
  newPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const OPENING = encodePosition(newPosition(2, 'enable1.90ef7a729517'));
const LETTERS = [11, 0, 82, 98, 25, 77, 69];

function table() {
  const [over, setOver] = createSignal(false);
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TaskContext>
          <WordTilesBoard
            position={OPENING}
            orientation="white"
            interactive={!over()}
            finalPosition={over() ? OPENING : undefined}
            sound={false}
            syncKey={0}
            testId="wt"
            setup={null}
            hand={LETTERS.join(',')}
            committed={[]}
            commitment={null}
            onAction={() => undefined}
          />
        </TaskContext>
      </IdProvider>
    </ClockProvider>
  ));
  return {
    view,
    square: (name: string) =>
      view.getByTestId(`wt-cell-${name}`).getAttribute('data-state'),
    end: () => {
      setOver(true);
      flush();
    },
  };
}

// regression: word-tiles-plays-on-after-resigning
test('a game that ends by a resignation puts the playing buttons away and takes the laid letters back', () => {
  const { view, square, end } = table();
  fireEvent.click(view.getByTestId('wt-rack-11'));
  fireEvent.click(view.getByTestId('wt-cell-h8'));
  expect(square('h8')).toBe('tentative');
  expect(view.getByTestId('wt-submit')).toBeInTheDocument();
  end();
  for (const action of ['submit', 'recall', 'shuffle', 'more', 'status'])
    expect(view.queryByTestId(`wt-${action}`)).toBeNull();
  expect(square('h8')).toBe('empty');
  for (const letter of LETTERS)
    expect(view.getByTestId(`wt-rack-${letter}`)).not.toHaveAttribute(
      'data-placed',
      'true'
    );
});

test('a board whose game is over takes no more letters', () => {
  const { view, square, end } = table();
  end();
  fireEvent.click(view.getByTestId('wt-rack-11'));
  fireEvent.click(view.getByTestId('wt-cell-h8'));
  expect(square('h8')).toBe('empty');
  expect(view.getByTestId('wt')).not.toHaveAttribute('data-drop-board');
});
