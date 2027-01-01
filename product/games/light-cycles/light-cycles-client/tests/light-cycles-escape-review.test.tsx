import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { lightCyclesEscape } from '@product/light-cycles-client/light-cycles-escape';
import { EscapeReview } from '@product/light-cycles-client/light-cycles-escape-review';
import { cleanup, screen } from '@solidjs/testing-library';
import { race } from './light-cycles-escape-race';
import { renderInDevice } from './render-in-device';

afterEach(cleanup);

test('try both directions on the same step and hear the result of each', async () => {
  const game = race(2, '1');
  game.move(4);
  game.move(14, ['black', 'up']);
  const before = game.move(12, ['black', 'right']);
  const after = game.move(1);
  const review = present(
    lightCyclesEscape('white', before, after, 3),
    'one escape'
  );
  renderInDevice(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <EscapeReview review={review} />
    </TaskContext>
  ));
  const open = screen.getByRole('button', { name: 'Could I have escaped?' });
  expect(open).toHaveAttribute('aria-expanded', 'false');
  open.click();
  const up = await screen.findByRole('button', { name: 'Go up' });
  const down = screen.getByRole('button', { name: 'Go down' });
  const answer = screen.getByRole('status');
  expect(answer).toHaveTextContent('Only your direction changes');
  expect(screen.getByText(/At column 40, row 7/)).toHaveTextContent('right');
  expect(screen.queryByRole('button', { name: 'Go left' })).toBeNull();
  down.click();
  expect(answer).toHaveTextContent('same cell at once');
  expect(down).toHaveAttribute('aria-pressed', 'true');
  up.click();
  expect(answer).toHaveTextContent('for that step at column 40, row 6');
  expect(up).toHaveAttribute('aria-pressed', 'true');
  expect(down).toHaveAttribute('aria-pressed', 'false');
  expect(game.advance(0)).toBe(after);
});
