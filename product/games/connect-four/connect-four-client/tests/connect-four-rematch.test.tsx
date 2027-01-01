import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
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
  expect(view.container.textContent).toContain(
    'Only this move stops every immediate win'
  );
  expect(
    view.getByTestId('rematch-board-column-4').getAttribute('aria-label')
  ).toContain('Suggested move');
  await click('board-column-6');
  expect(view.container.textContent).toContain('Bot is thinking');
  expect(view.getByTestId('rematch-hint')).toBeDisabled();
  expect(view.getByTestId('rematch-undo')).toBeEnabled();
  await click('undo');
  expect(view.getByTestId('rematch-board-column-6')).toHaveFocus();
  clock.advance(500);
  await settled();
  expect(view.container.textContent).toContain('Your turn');
  await click('board-column-6');
  view.getByTestId('rematch-restart').focus();
  clock.advance(500);
  await settled();
  expect(view.container.textContent).toContain('The bot won');
  expect(view.getByTestId('rematch-restart')).toHaveFocus();
  expectFinishedControls(view);
  await click('undo');
  expect(view.getByTestId('rematch-board-column-6')).toHaveFocus();
  await click('board-column-4');
  clock.advance(500);
  await settled();
  expect(view.container.textContent).toContain('Your turn');
  await click('restart');
  expect(view.getByTestId('rematch-board-column-4')).toHaveFocus();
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
    expectFinishedControls(view);
  } finally {
    view.unmount();
  }
});

function smallPractice(position: string) {
  const time = createHarnessClock();
  const view = renderWithI18n(() => (
    <OnDevice saved={{}}>
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width: 320, height: 568 }}>
          <ConnectFourRematch position={position} onExit={() => {}} />
        </TaskContext>
      </ClockProvider>
    </OnDevice>
  ));
  return { view, time };
}

function expectFinishedControls(
  view: ReturnType<typeof smallPractice>['view']
) {
  for (const id of ['clue', 'hint', 'pop'])
    expect(view.queryByTestId('rematch-' + id)).toBeNull();
  for (const name of ['Undo', 'Restart'])
    expect(view.getByRole('button', { name })).toBeEnabled();
}

const ending = '4387558804063727850638638287055446627372664322371052501014';

for (const [position, focus] of [
  ['c4:1:6105515324463254', 'Which stack'],
  ['c4:1:6105515324463255', 'Trace the diagonals'],
  ['c4:2:c81:0,7,1,7,2,6', 'Look across row 1'],
  ['c4:2:c72:0,1,0,1,0,1', 'win this round'],
  ['c4:2:c91:2,8,3,8,4,8', 'setup that wins'],
] as const) {
  test(
    'a hint can be dismissed without revealing the move in ' + position,
    async () => {
      const { view } = smallPractice(position);
      try {
        await settled();
        const clue = view.getByRole('button', { name: 'Hint' });
        clue.click();
        await settled();
        expect(view.container.textContent).toContain(focus);
        expect(
          view.queryByRole('button', { name: /Suggested move/ })
        ).toBeNull();
        clue.click();
        await settled();
        expect(view.container.textContent).not.toContain(focus);
        expect(view.container.textContent).toContain('Your turn');
      } finally {
        view.unmount();
      }
    }
  );
}

test('a Pop Out hint teaches the row without choosing a column or switching the tool', async () => {
  const { view } = smallPractice('c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6');
  try {
    await settled();
    const board = view.getByTestId('rematch-board');
    const clue = view.getByRole('button', { name: 'Hint' });
    clue.click();
    await settled();
    expect(view.container.textContent).toContain('Look across row 2');
    expect(view.container.textContent).not.toContain('column 4 to win');
    expect(view.queryByRole('group', { name: 'Move estimates' })).toBeNull();
    expect(view.queryByRole('button', { name: /Suggested move/ })).toBeNull();
    expect(board).not.toHaveAttribute('data-pop-mode');
    expect(clue).toHaveAttribute('aria-pressed', 'true');
    view.getByRole('button', { name: 'Show move' }).click();
    await settled();
    expect(view.container.textContent).toContain(
      'Pop the bottom disc in column 4 to win.'
    );
    expect(board).toHaveAttribute('data-pop-mode', 'true');
    expect(clue).toHaveAttribute('aria-pressed', 'false');
    clue.click();
    await settled();
    expect(board).not.toHaveAttribute('data-pop-mode');
    expect(view.queryByRole('button', { name: /Suggested move/ })).toBeNull();
    view.getByTestId('rematch-pop').click();
    await settled();
    expect(view.container.textContent).not.toContain('Look across row 2');
    expect(board).toHaveAttribute('data-pop-mode', 'true');
    clue.click();
    await settled();
    expect(board).toHaveAttribute('data-pop-mode', 'true');
    view.getByTestId('rematch-board-column-4').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Both made a line. You win because you popped.'
    );
    expect(view.container.textContent).not.toContain('Look across row 2');
    expectFinishedControls(view);
  } finally {
    view.unmount();
  }
});

test('a pop can give the bot a line immediately, and undo clears that explanation', async () => {
  const { view, time } = smallPractice('c4:2:p71:3,0,4,1,6,2,4,3');
  try {
    await settled();
    view.getByTestId('rematch-pop').click();
    await settled();
    view.getByTestId('rematch-board-column-4').click();
    await settled();
    time.clock.advance(500);
    await settled();
    expect(view.container.textContent).toContain(
      'The bot wins. Your pop completed its line.'
    );
    expectFinishedControls(view);
    view.getByTestId('rematch-undo').click();
    await settled();
    expect(view.container.textContent).not.toContain('Your pop');
    expect(view.getByTestId('rematch-board-column-4')).toHaveFocus();
    expect(view.container.textContent).toContain('Your turn');
    expect(view.getByTestId('rematch-pop')).toBeEnabled();
    expect(view.getByTestId('rematch-clue')).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(view.getByTestId('rematch-hint')).toBeEnabled();
    view.getByTestId('rematch-board-column-6').click();
    await settled();
    expect(view.container.textContent).toContain('You won this line');
    expect(view.container.textContent).not.toContain('Both made a line');
  } finally {
    view.unmount();
  }
});

test('the same tie-break credits the bot when it makes the pop', async () => {
  const { view, time } = smallPractice('c4:2:p71:2,0,0,1,1,4,3,3,3,5,2');
  try {
    await settled();
    view.getByTestId('rematch-board-column-7').click();
    await settled();
    time.clock.advance(500);
    await settled();
    expect(view.container.textContent).toContain(
      'Both made a line. The bot wins because it popped.'
    );
    expectFinishedControls(view);
    view.getByTestId('rematch-restart').click();
    await settled();
    expect(view.container.textContent).not.toContain('Both made a line');
    expect(view.getByTestId('rematch-clue')).toBeEnabled();
    expect(view.getByTestId('rematch-undo')).toBeDisabled();
  } finally {
    view.unmount();
  }
});

test('the only drawing move in Connect Five replaces an estimate when requested', async () => {
  const { view } = smallPractice('c4:2:c91:' + Array.from(ending).join(','));
  try {
    await settled();
    expect(view.container.textContent).not.toContain('With best play');
    view.getByRole('button', { name: 'Hint' }).click();
    await settled();
    expect(view.container.textContent).toContain('You can hold a draw');
    expect(view.container.textContent).not.toContain('With best play');
    expect(view.queryByRole('button', { name: /Suggested move/ })).toBeNull();
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Drop in column 2 to secure a draw.'
    );
    expect(view.container.textContent).toContain(
      'With best play · Column 2 draws · Column 5 loses'
    );
    expect(view.queryByRole('group', { name: 'Move estimates' })).toBeNull();
    expect(view.getByTestId('rematch-board-column-2')).toHaveAccessibleName(
      /Suggested move/
    );
    view.getByTestId('rematch-board-column-2').click();
    await settled();
    expect(view.container.textContent).not.toContain('With best play');
  } finally {
    view.unmount();
  }
});

test('the practice opponent also finds the only draw in the same ending', async () => {
  const { view, time } = smallPractice(
    'c4:2:c91:' + Array.from(ending.slice(0, -1)).join(',')
  );
  try {
    await settled();
    view.getByTestId('rematch-board-column-5').click();
    await settled();
    time.clock.advance(500);
    await settled();
    expect(view.getByTestId('rematch-board-cell-28')).toHaveAttribute(
      'data-last',
      'true'
    );
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Drop in column 2 to secure a draw.'
    );
  } finally {
    view.unmount();
  }
});

test('a proven loss shows the outcomes without highlighting a false escape', async () => {
  const { view } = smallPractice('c4:1:2046026014606523501455552226443613410');
  try {
    await settled();
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Every move loses with best play.'
    );
    expect(view.queryByRole('button', { name: /Suggested move/ })).toBeNull();
  } finally {
    view.unmount();
  }
});

test('a proven pop wins even when dropping in the same column draws', async () => {
  const cycle = '0,1,p0,p1,';
  const { view } = smallPractice(
    'c4:2:p71:' + cycle.repeat(17) + '2,0,0,1,1,4,3,3,3,5,2,6,6,6'
  );
  try {
    await settled();
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Pop column 4 to force a win.'
    );
    expect(view.container.textContent).toContain('Popping column 4 wins');
    expect(view.getByTestId('rematch-board')).toHaveAttribute(
      'data-pop-mode',
      'true'
    );
    view.getByTestId('rematch-board-column-4').click();
    await settled();
    expect(view.container.textContent).toContain('You win because you popped');
  } finally {
    view.unmount();
  }
});

test('a missed Pop Out defense teaches both safe pops on request and lets the player try the alternative', async () => {
  const { view, time } = smallPractice('c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6,p3');
  try {
    await settled();
    expect(view.container.textContent).toContain('From move 12');
    expect(view.container.textContent).not.toContain('popping column 4');
    view.getByRole('button', { name: 'Hint' }).click();
    await settled();
    expect(view.container.textContent).toContain('Which discs would fall?');
    expect(view.container.textContent).not.toContain('Pop column 2 to defend');
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'They can win by popping column 4'
    );
    expect(view.container.textContent).toContain('Pop column 2 to defend');
    expect(view.container.textContent).toContain(
      'Popping column 1 also stops every immediate win'
    );
    expect(
      view.getByTestId('rematch-board-column-2').getAttribute('aria-label')
    ).toContain('Suggested move');
    view.getByTestId('rematch-board-column-1').click();
    await settled();
    expect(view.container.textContent).toContain('Bot is thinking');
    expect(view.container.textContent).not.toContain('popping column 4');
    time.clock.advance(500);
    await settled();
    expect(view.container.textContent).toContain('Your turn');
  } finally {
    view.unmount();
  }
});

test('practice names both ends of a lost fork without highlighting a false defense', async () => {
  const { view } = smallPractice('c4:1:16263');
  try {
    await settled();
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Winning drops in columns 1 and 5'
    );
    expect(view.container.textContent).toContain(
      'No move stops every immediate win'
    );
    for (let column = 1; column <= 7; column++) {
      expect(
        view
          .getByTestId('rematch-board-column-' + column)
          .getAttribute('aria-label')
      ).not.toContain('Suggested move');
    }
  } finally {
    view.unmount();
  }
});

test('a drop and a pop in the same column are distinct defenses', async () => {
  const { view } = smallPractice('c4:2:p71:5,6,1,1,1,4,6,6,4,4,3,3,4,5,1,0,5');
  try {
    await settled();
    view.getByTestId('rematch-hint').click();
    await settled();
    expect(view.container.textContent).toContain(
      'Block the threat in column 7 with a drop'
    );
    expect(view.container.textContent).toContain(
      'Popping column 7 also stops every immediate win'
    );
    view.getByTestId('rematch-pop').click();
    await settled();
    expect(view.container.textContent).not.toContain('Block the threat');
    expect(
      view.getByTestId('rematch-board-column-7').getAttribute('aria-label')
    ).not.toContain('Suggested move');
  } finally {
    view.unmount();
  }
});
