import { expect, test } from 'bun:test';
import { connectFourPresentation as ui } from '../src/connect-four-presentation';

const draw = '151104336246566510422062333440311400225556';

test('series ending on a non-clinching win describes the limit, even on a sparse board', () => {
  const moves = [...(draw.repeat(7) + '0101010')];
  const position = 'c4:2:c72:' + moves.join(',');
  expect(ui.rulesDrawDescription?.(position)).toBe(
    'Series limit reached. Game drawn.'
  );
  expect(ui.endingDescription('series limit')).toBe(
    'Series limit reached. Game drawn.'
  );
  expect(ui.endingLabel('series limit')).toBe('series limit');
});

test('single-round limits and full boards remain distinct from unfinished or invalid games', () => {
  const pop = Array.from({ length: 21 }, () => '0,1,p0,p1').join(',');
  expect(ui.rulesDrawDescription?.('c4:2:p71:' + pop)).toBe(
    'Move limit reached. Game drawn.'
  );
  expect(ui.rulesDrawDescription?.('c4:1:' + draw)).toBe(
    'The board filled up without a winning line.'
  );
  for (const position of ['c4:1:0', 'c4:1:0101010', 'malformed'])
    expect(ui.rulesDrawDescription?.(position)).toBeUndefined();
});
