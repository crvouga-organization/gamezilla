import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { OnDevice } from '../src/connect-four-device.example';
import { ConnectFourRematch } from '../src/connect-four-rematch';
import { settled } from './render';

test('a replay branch can cancel a pending bot, undo a loss and defend without altering the record', async () => {
  const { clock, timers } = createHarnessClock();
  let exits = 0;
  const view = renderWithI18n(() => (
    <OnDevice saved={{}}>
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <ConnectFourRematch
            position="c4:1:0616253"
            onExit={() => {
              exits++;
            }}
          />
        </TaskContext>
      </ClockProvider>
    </OnDevice>
  ));
  const click = async (id: string) => {
    view.getByTestId('rematch-' + id).click();
    await settled();
  };
  await settled();
  expect(view.container.textContent).toContain('From move 6');
  await click('hint');
  expect(view.container.textContent).toContain('Block the threat in column 4');
  expect(
    view.getByTestId('rematch-board-column-4').getAttribute('aria-label')
  ).toContain('Suggested move');
  await click('board-column-6');
  expect(view.container.textContent).toContain('Bot is thinking');
  await click('undo');
  clock.advance(500);
  await settled();
  expect(view.container.textContent).toContain('Your turn');
  await click('board-column-6');
  clock.advance(500);
  await settled();
  expect(view.container.textContent).toContain('The bot won');
  await click('undo');
  await click('board-column-4');
  clock.advance(500);
  await settled();
  expect(view.container.textContent).toContain('Your turn');
  await click('restart');
  await click('hint');
  expect(view.container.textContent).toContain('Block the threat in column 4');
  await click('exit');
  expect(exits).toBe(1);
});

test('post-game tactical exercises open from exercises, hint the answer, explain the fix, and advance', async () => {
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <OnDevice saved={{}}>
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <ConnectFourRematch
            position="c4:1:0010203"
            exercises={[
              {
                position: 'c4:1:00102',
                actions: ['3'],
                title: 'Retry move 3',
                explanation: 'That closes the gap before Red makes four.',
              },
              {
                position: 'c4:1:43355632',
                actions: ['4'],
                title: 'Both ends open',
                explanation: 'Column 5 forks both sides of the row.',
              },
            ]}
            onExit={() => undefined}
          />
        </TaskContext>
      </ClockProvider>
    </OnDevice>
  ));
  const click = async (id: string) => {
    view.getByTestId('rematch-' + id).click();
    await settled();
  };
  await settled();
  expect(view.container.textContent).toContain('Retry move 3 · 1 of 2');
  await click('hint');
  expect(
    view.getByTestId('rematch-board-column-4').getAttribute('data-previewed')
  ).toBe('true');
  await click('board-column-4');
  expect(view.container.textContent).toContain(
    'That closes the gap before Red makes four.'
  );
  clock.advance(500);
  await settled();
  await click('next');
  expect(view.container.textContent).toContain('Both ends open · 2 of 2');
});
