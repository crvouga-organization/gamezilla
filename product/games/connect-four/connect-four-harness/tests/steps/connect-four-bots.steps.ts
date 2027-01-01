import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  connectFourCompanion,
  practiceEndgame,
} from '@product/connect-four-client/connect-four-review';
import {
  connectFourBotTactics,
  establishConnectFourBotPosition,
} from '@product/connect-four-harness/connect-four-bots';
import { decodeConnectFour } from '@product/connect-four-shared/connect-four';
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

Given(
  'Alice is practicing Connect Five with only columns 2 and 5 open',
  (w) => {
    const ending = '4387558804063727850638638287055446627372664322371052501014';
    w.memo.set('endgame', 'c4:2:c91:' + Array.from(ending).join(','));
  }
);
When('Alice asks for a hint in this Connect Five ending', (w) => {
  const record = w.memo.get('endgame');
  if (typeof record !== 'string')
    throw new Error('Missing Connect Five ending');
  const hint = present(
    practiceEndgame(decodeConnectFour(record)),
    'exact hint'
  );
  w.memo.set('endgame-step', hint.step);
  w.memo.set('endgame-clue', hint.clue);
  w.memo.set('endgame-summary', hint.summary);
});
Then('the first clue says a draw is possible without naming a column', (w) => {
  expect(w.memo.get('endgame-clue')).toContain('You can hold a draw');
  expect(w.memo.get('endgame-clue')).not.toMatch(/column|[0-9]/i);
});
Then(
  'the hint recommends the only draw in column 2 and marks column 5 as losing',
  (w) => {
    expect(w.memo.get('endgame-step')).toEqual({ kind: 'drop', column: 1 });
    expect(w.memo.get('endgame-summary')).toBe(
      'With best play · Column 2 draws · Column 5 loses'
    );
  }
);

Given(
  'Alice can make a winning line for both players by popping column 4',
  (w) => {
    w.memo.set('pop-position', 'c4:2:p71:2,0,0,1,1,4,3,3,3,5,2,6');
  }
);
Given(
  'Alice can make a winning line for the bot alone by popping column 4',
  (w) => {
    w.memo.set('pop-position', 'c4:2:p71:3,0,4,1,6,2,4,3');
  }
);
When('Alice pops column 4 and reviews the finish', (w) => {
  const position = w.memo.get('pop-position');
  if (typeof position !== 'string') throw new Error('Missing Pop Out position');
  const result = present(
    connectFourRules.play(position, 'p71:p3', '', []),
    'legal pop'
  );
  const moves = connectFourRules.moves(result.position, '', []);
  const review = connectFourCompanion.review({
    moves,
    viewer: 'white',
    from: moves.length - 1,
  });
  w.memo.set('pop-winner', result.winner);
  w.memo.set('pop-rack', decodeConnectFour(result.position));
  w.memo.set('pop-message', review.next()?.message);
});
Then('the review explains that Alice wins because she made the pop', (w) => {
  expect(w.memo.get('pop-winner')).toBe('white');
  expect(w.memo.get('pop-message')).toContain(
    'Both players make a line. The player who popped wins the round.'
  );
});
Then("the rack distinguishes Alice's winning line from the bot's line", (w) => {
  expect(w.memo.get('pop-rack')).toMatchObject({
    winning: [7, 8, 9, 10],
    otherLine: [3, 4, 5, 6],
  });
});
Then('the review explains why the bot wins without another turn', (w) => {
  expect(w.memo.get('pop-winner')).toBe('black');
  expect(w.memo.get('pop-message')).toContain(
    'The pop completes only the opponent’s line. They win the round.'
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
