import { expect, test } from 'bun:test';
import { decodeConnectFour } from '../src/connect-four';
import { exactEndgame } from '../src/connect-four-endgame';
import { formatRulesAction } from '../src/connect-four-steps';
import { legalSteps } from '../src/connect-four-variants';

function outcomes(record: string) {
  const game = decodeConnectFour(record);
  const choices = exactEndgame(game);
  if (!choices) return null;
  expect(choices).toHaveLength(legalSteps(game).length);
  return Object.fromEntries(
    choices.map((choice) => [
      formatRulesAction(game.config, choice),
      choice.forced,
    ])
  );
}

const draw = '611523561222603364514146102042630440033555';

test('a recorded draw can include a missed win, a drawing defense and a losing drop', () => {
  expect(outcomes('c4:1:' + draw.slice(0, 36))).toEqual({
    '5': 'win',
    '0': 'draw',
    '3': 'loss',
  });
  expect(outcomes('c4:1:' + draw.slice(0, 37))).toEqual({
    '5': 'draw',
    '3': 'loss',
  });
  expect(outcomes('c4:1:' + draw.slice(0, 41))).toEqual({ '5': 'draw' });
});

test('early, terminal and over-budget positions yield no partial proof', () => {
  expect(outcomes('c4:1:' + draw.slice(0, 35))).toBeNull();
  expect(outcomes('c4:1:' + draw)).toBeNull();
  expect(outcomes('c4:1:162246200623210135623461545613455300')).toBeNull();
});

test('wide boards use their own capacity, alignment length and action tags', () => {
  const wide = '14365072143650721456752043254553446721733107706613';
  const five = '385574616184586523150780732764548215377272121830832030414';
  expect(outcomes('c4:2:c81:' + Array.from(wide).join(','))).toEqual({
    'c81:2': 'win',
    'c81:0': 'draw',
    'c81:1': 'draw',
    'c81:6': 'draw',
  });
  expect(outcomes('c4:2:c91:' + Array.from(five).join(','))).toEqual({
    'c91:0': 'win',
    'c91:6': 'draw',
    'c91:4': 'loss',
  });
});

const cycles = '0,1,p0,p1,';
const simultaneous = cycles.repeat(17) + '2,0,0,1,1,4,3,3,3,5,2,6,6,6';

test('Pop Out follows the move clock and awards simultaneous lines to the mover', () => {
  expect(outcomes('c4:2:p71:' + Array.from(draw).join(','))).toBeNull();
  const choices = outcomes('c4:2:p71:' + simultaneous);
  expect(choices).toMatchObject({
    'p71:p3': 'win',
    'p71:3': 'draw',
    'p71:p2': 'draw',
  });
  expect(choices).not.toHaveProperty('p71:p1');
});

test('a new round prevents a match proof, and the cap draws unless the point clinches', () => {
  const round = cycles.repeat(21);
  const won = '0,1,0,1,0,1,0,';
  const series = 'c4:2:p72:';
  expect(outcomes(series + simultaneous)).toBeNull();
  expect(outcomes(series + round.repeat(7) + simultaneous)?.['p72:p3']).toBe(
    'draw'
  );
  expect(
    outcomes(series + round + won + round.repeat(5) + simultaneous)?.['p72:p3']
  ).toBe('win');
});
