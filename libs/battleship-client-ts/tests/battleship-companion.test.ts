import { expect, test } from 'bun:test';
import { battleshipGameClient } from '@libs/battleship-client-ts/battleship-game-client';
import { battleshipPresentation } from '@libs/battleship-client-ts/battleship-presentation';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { battleshipRules } from '@libs/battleship-shared-ts/battleship-rules';
import { battleshipCompanionTip } from '../src/battleship-companion';

function present<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Missing ${label}`);
  }
  return value;
}

function study(...actions: string[]) {
  return battleshipCompanionTip(encodeBattleshipPosition(actions), 'white');
}

test('use only our public hits and stop following a sunk ship', () => {
  expect(study('a1:miss', 'a1:hit')?.topic).toBe('fleetSearch');
  const one = ['a1:hit', 'd1:miss'];
  expect(study(...one)?.topic).toBe('fleetHit');
  expect(study(...one, 'b1:hit', 'd2:miss')?.message).toContain('C1');
  const sunk = [...one, 'b1:sunk:destroyer:a1+b1', 'd2:miss'];
  expect(study(...sunk)?.topic).toBe('fleetSunk');
  expect(study(...sunk, 'j9:miss', 'e3:miss')?.message).toContain(
    'possible ship placements'
  );
  expect(
    study(...sunk, 'j9:miss', 'e3:miss', 'a3:miss', 'e4:miss')?.message
  ).toContain('3 squares');
});

test('exposes matchmaking quickAction and lazy engine-backed GameCompanion review/suggest', async () => {
  expect(
    battleshipGameClient.actions.filter((a) => a.featured).map((a) => a.kind)
  ).toEqual(['matchmaking']);
  expect(battleshipPresentation.Study).toBeDefined();
  const loader = present(battleshipPresentation.companion, 'companion loader');
  const companion = await loader();

  const actions = [
    'b1:miss',
    'j1:miss',
    'a2:miss',
    'j2:miss',
    'a1:miss',
    'j3:miss',
    'e5:hit',
    'j4:miss',
    'h8:miss',
    'j5:miss',
    'e6:sunk:destroyer:e5+e6',
  ];
  const finalPos = encodeBattleshipPosition(actions);
  const moves = battleshipRules.moves(finalPos, '', actions);
  const reviewer = companion.review({ moves, viewer: 'white' });
  expect(reviewer.total).toBe(actions.length);

  const verdicts = [];
  for (let i = 0; i < reviewer.total; i++) {
    expect(reviewer.think()).toBe(true);
    verdicts.push(present(reviewer.next(), 'verdict'));
  }

  expect(verdicts[4]?.grade).toBe('mistake');
  expect(verdicts[4]?.remarks[0]?.topic).toBe('fleetSearch');
  expect(verdicts[4]?.better).not.toBeNull();
  expect(verdicts[8]?.grade).toBe('mistake');
  expect(verdicts[8]?.remarks[0]?.topic).toBe('fleetHit');
  expect(verdicts[10]?.remarks[0]?.topic).toBe('fleetSunk');
  expect(['great', 'best']).toContain(present(verdicts[10], 'sink').grade);

  const hitPos = encodeBattleshipPosition(['e5:hit', 'a1:miss']);
  const suggestion = present(companion.suggest(hitPos), 'suggest');
  expect(['d5', 'f5', 'e4', 'e6']).toContain(suggestion.action);
  expect(suggestion.steps).toHaveLength(2);
  expect(companion.watch(hitPos)[0]?.topic).toBe('fleetHit');
  expect(companion.greet({}).topic).toBe('fleetSearch');
  expect(companion.outlook(hitPos, 'white').topic).toBe('fleetHit');
  expect(companion.reading('g1').mood).toBe('thinking');
  expect(
    companion.recap({ id: 'g1', viewer: 'white', outcome: null, verdicts }).mood
  ).toBe('curious');
});
