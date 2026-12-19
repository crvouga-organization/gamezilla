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

test('a completed five-in-a-row game can be practiced from either winning end', async () => {
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <OnDevice saved={{}}>
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <ConnectFourRematch
            position="c4:2:c91:2,0,3,0,4,0,5,0,6"
            onExit={() => {}}
          />
        </TaskContext>
      </ClockProvider>
    </OnDevice>
  ));
  try {
    await settled();
    expect(view.container.textContent).toContain('From move 9');
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain('Connect five in column 7');
    expect(view.container.textContent).toContain('column 2 also wins');
    view.getByTestId('rematch-board-column-2').click();
    await settled();
    expect(view.container.textContent).toContain('You won this line');
  } finally {
    view.unmount();
  }
});

test('practice offers both forced setups and lets the player follow the alternative to a win', async () => {
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <OnDevice saved={{}}>
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <ConnectFourRematch
            position="c4:2:c91:2,8,3,8,4,8,1,0,5"
            onExit={() => {}}
          />
        </TaskContext>
      </ClockProvider>
    </OnDevice>
  ));
  try {
    await settled();
    expect(view.container.textContent).toContain('From move 7');
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Drop in column 2. Every reply'
    );
    expect(view.container.textContent).toContain(
      'Dropping in column 6 also works'
    );
    view.getByTestId('rematch-board-column-6').click();
    await settled();
    time.clock.advance(500);
    await settled();
    view.getByTestId('rematch-hint').click();
    await settled();
    const finish = view.container.textContent?.match(
      /Connect five in column ([27])/
    );
    expect(finish).toBeTruthy();
    view.getByTestId('rematch-board-column-' + finish?.[1]).click();
    await settled();
    expect(view.container.textContent).toContain('You won this line');
  } finally {
    view.unmount();
  }
});

test('a non-clinching line on the last round ends practice in a series draw', async () => {
  const time = createHarnessClock();
  const position = 'c4:2:p72:' + '0,1,p0,p1,'.repeat(147) + '2,0,3,0,6,6,4,0';
  const view = renderWithI18n(() => (
    <OnDevice saved={{}}>
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <ConnectFourRematch position={position} onExit={() => {}} />
        </TaskContext>
      </ClockProvider>
    </OnDevice>
  ));
  try {
    await settled();
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).not.toContain('Connect four in');
    view.getByTestId('rematch-board-column-2').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Series drawn. Round limit reached.'
    );
  } finally {
    view.unmount();
  }
});
