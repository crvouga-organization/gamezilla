import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { connectFourCompanion } from '@product/connect-four-client/connect-four-review';
import {
  connectFourBotTactics,
  establishConnectFourBotPosition,
} from '@product/connect-four-harness/connect-four-bots';
import { connectFourRules } from '@product/connect-four-shared/connect-four-rules';
import { Given, Then, When } from '@product/test-world-harness/define';
import { four } from './connect-four-world';

Given('a Hard Connect Four bot can win on its turn', async (w) => {
  await w.s.apply(establishConnectFourBotPosition, [0, 0, 1, 1]);
});
Given(
  "a Hard Connect Four bot can prevent the opponent's next-turn victory",
  async (w) => {
    await w.s.apply(establishConnectFourBotPosition, [3, 4, 5]);
  }
);
When('the Connect Four bot plays', async (w) => {
  await w.s.advanceTime(1000);
});
Then('the Connect Four bot wins immediately', async (w) => {
  expect((await four(w)).current?.outcome).toBe('black wins by four in a row');
});
Then('the opponent has no immediate Connect Four victory', async (w) => {
  expect((await w.s.read(connectFourBotTactics)).immediateOpponentWin).toBe(
    false
  );
});

const popThreat = 'c4:2:p71:6,2,0,0,1,1,4,3,3,3,5,2';
Given(
  'Alice is practicing Connect Four against a bot that can win by popping column 4',
  (w) => {
    const ignored = present(
      connectFourRules.play(popThreat, 'p71:6', '', []),
      'ignoring the threat'
    );
    expect(
      connectFourRules.play(ignored.position, 'p71:p3', '', [])?.winner
    ).toBe('black');
    w.memo.set('pop-threat', popThreat);
  }
);
When('Alice asks for the Connect Four hints', (w) => {
  const position = w.memo.get('pop-threat');
  if (typeof position !== 'string') throw new Error('Missing Pop Out position');
  const hint = present(connectFourCompanion.suggest(position), 'Pop Out hint');
  w.memo.set('first-clue', hint.steps[0]?.message);
  w.memo.set('first-marks', hint.steps[0]?.cells);
  w.memo.set('defense', hint.action);
  w.memo.set('last-clue', hint.steps.at(-1)?.message);
});
Then(
  'the first hint warns about a winning pop and marks more than one column',
  (w) => {
    expect(w.memo.get('first-clue')).toContain('They can win with a pop.');
    expect(w.memo.get('first-marks')).toEqual([
      'column-0',
      'column-1',
      'column-2',
    ]);
  }
);
Then(
  'the final hint explains why the same pop in column 4 would now win for Alice',
  (w) => {
    const action = w.memo.get('defense');
    if (typeof action !== 'string') throw new Error('Missing Pop Out defense');
    const defended = present(
      connectFourRules.play(popThreat, action, '', []),
      'legal defense'
    );
    expect(w.memo.get('last-clue')).toContain(
      'If they pop column 4 now, you win the round.'
    );
    expect(
      connectFourRules.play(defended.position, 'p71:p3', '', [])?.winner
    ).toBe('white');
  }
);
