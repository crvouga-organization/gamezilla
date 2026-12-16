import { expect, test } from 'bun:test';
import { sunkShipCells } from '@libs/battleship-shared-ts/battleship-intel';
import { decodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { rules, setupRules } from './battleship-oracle';

const WHITE_FLEET =
  'fleet:carrier@a1v;battleship@b1v;cruiser@c1v;submarine@d1v;destroyer@e1v';
const BLACK_FLEET = 'fleet:carrier@a1h;battleship@a5h;submarine@a7h';

test.each([
  {
    name: 'vertical destroyer beside a horizontal hit',
    placements: 'cruiser@d3h;destroyer@c3v',
    proposals: ['d3', 'j1', 'c4', 'j2', 'c3'],
    expected: {
      action: 'c3:sunk:destroyer:c3+c4',
      destroyerCells: ['c3', 'c4'],
    },
  },
  {
    name: 'horizontal destroyer with a hit beyond its stern',
    placements: 'cruiser@f3h;destroyer@d3h',
    proposals: ['d3', 'j1', 'f3', 'j2', 'e3'],
    expected: {
      action: 'e3:sunk:destroyer:d3+e3',
      destroyerCells: ['d3', 'e3'],
    },
  },
])(
  'reveals the actual cells of a $name',
  ({ placements, proposals, expected }) => {
    const fleets = {
      white: WHITE_FLEET,
      black: `${BLACK_FLEET};${placements}`,
    };
    const actions: string[] = [];
    for (const proposal of proposals) {
      const position = rules.replay(actions, actions.length);
      actions.push(
        present(setupRules.resolve(position, proposal, fleets), 'shot')
      );
    }

    const battle = decodeBattleshipPosition(
      rules.replay(actions, actions.length)
    );
    expect({
      action: actions.at(-1),
      destroyerCells: sunkShipCells(battle.shots.white).get('destroyer'),
    }).toEqual(expected);
  }
);

test('play and replay reject forged sunk ship cells', () => {
  const actions = [
    'c3:hit',
    'd4:hit',
    'b3:hit',
    'j1:miss',
    'c2:hit',
    'j2:miss',
    'c5:miss',
    'j3:miss',
  ];
  const position = rules.replay(actions, actions.length);
  expect(
    rules.play(position, 'c4:sunk:destroyer:c3+c4', '', actions)
  ).not.toBeNull();
  for (const forged of [
    'c4:sunk:destroyer:c4',
    'c4:sunk:destroyer:c2+c3+c4',
    'c4:sunk:destroyer:b3+c3',
    'c4:sunk:destroyer:c4+c4',
    'c4:sunk:destroyer:c4+c3',
    'c4:sunk:destroyer:c2+c4',
    'c4:sunk:destroyer:c4+d4',
    'c4:sunk:destroyer:b4+c4',
    'c4:sunk:destroyer:c4+c5',
    'c4:sunk:cruiser:b3+c3+c4',
  ]) {
    expect(rules.play(position, forged, '', actions)).toBeNull();
    expect(() =>
      rules.replay([...actions, forged], actions.length + 1)
    ).toThrow('Invalid Battleship action history');
  }
});

test('non-classic modes attribute orthogonally touching sunk ships accurately', () => {
  const fleets = {
    white: WHITE_FLEET,
    black:
      'fleet:carrier@a10h;battleship@f10h;submarine@b2h;cruiser@d3h;destroyer@c3v',
  };
  let position = 'bs:2:arcade:';
  const shots = [
    ['d3', 'j1'],
    ['c4', 'j2'],
    ['c3', 'j3'],
    ['c2', 'j4'],
    ['b2', 'j5'],
    ['d2', 'j6'],
    ['e3', 'j7'],
    ['f3', 'j8'],
  ] as const;
  for (const [whiteShot, blackShot] of shots) {
    const whiteAction = present(
      setupRules.resolve(position, whiteShot, fleets),
      'white action'
    );
    position = present(rules.play(position, whiteAction, '', []), 'w').position;
    const blackAction = present(
      setupRules.resolve(position, blackShot, fleets),
      'black action'
    );
    position = present(rules.play(position, blackAction, '', []), 'b').position;
  }
  const battle = decodeBattleshipPosition(position);
  const sunk = sunkShipCells(battle.shots.white);
  expect(sunk.get('destroyer')).toEqual(['c3', 'c4']);
  expect(sunk.get('submarine')).toEqual(['b2', 'c2', 'd2']);
  expect(sunk.get('cruiser')).toEqual(['d3', 'e3', 'f3']);
});
