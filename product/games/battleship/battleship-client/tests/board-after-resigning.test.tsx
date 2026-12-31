import { afterEach, expect, test } from 'bun:test';
import { BattleshipBoard } from '@product/battleship-client/battleship-board';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

afterEach(cleanup);

const POSITION = encodeBattleshipPosition(['a1:miss']);
const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

// regression: battleship-plans-shots-after-the-game
test('a rival who gives up on their own turn leaves no shot to plan', () => {
  const [over, setOver] = createSignal(false);
  const view = renderBoard(() => (
    <BattleshipBoard
      position={POSITION}
      orientation="white"
      interactive={false}
      finalPosition={over() ? POSITION : undefined}
      sound={false}
      syncKey={0}
      setup={FLEET}
      hand={null}
      committed={[]}
      commitment={null}
      testId="table"
      onAction={() => undefined}
    />
  ));
  fireEvent.click(byTestId('table-view-target'));
  fireEvent.click(byTestId('table-target-d5'));
  flush();
  expect(byTestId('table-queued').textContent).toContain(
    'D5 is queued for your turn'
  );
  setOver(true);
  flush();
  expect(view.queryByTestId('table-queued')).toBeNull();
  expect(view.queryByTestId('table-queue-hint')).toBeNull();
  fireEvent.click(byTestId('table-view-target'));
  flush();
  expect(view.queryByTestId('table-queue-hint')).toBeNull();
  expect(byTestId('table-target-d5').getAttribute('aria-label')).not.toContain(
    'Queue a shot'
  );
});
