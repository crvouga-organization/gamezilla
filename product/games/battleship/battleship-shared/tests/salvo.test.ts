import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { rulesChooseTurn } from '@platform/turn-game-shared/matched-turns';
import { chooseBattleshipShot } from '@product/battleship-shared/battleship-bot';
import {
  decodeBattleshipPosition,
  encodeBattleshipPosition,
} from '@product/battleship-shared/battleship-position';
import {
  battleshipSetupRules,
  canProposeBattleshipShot,
  resolveBattleshipShot,
  battleshipRules as rules,
} from '@product/battleship-shared/battleship-rules';
import { salvoShotCount } from '@product/battleship-shared/battleship-salvo';
import { parseRound } from '@product/battleship-shared/shot-codec';
import { seededFleets } from './battleship-oracle';

const fleets = {
  white:
    'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h',
  black:
    'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h',
};

const salvoStart = encodeBattleshipPosition([], 'salvo');
const salvoArcade = encodeBattleshipPosition([], 'salvo-arcade');
const config = present(rules.configuration, 'options');

function fire(position: string, proposal: string) {
  const action = present(
    resolveBattleshipShot(position, proposal, fleets),
    `legal proposal ${proposal}`
  );
  return present(rules.play(position, action, '', []), 'round');
}

test('host choices compose salvo with powers and restart cleanly', () => {
  expect(config.apply('bs:1:', 'salvo')).toBe(salvoStart);
  expect(config.apply(salvoStart, 'powers-on')).toBe(salvoArcade);
  expect(config.apply('bs:2:arcade:', 'salvo')).toBe(salvoArcade);
  expect(config.apply(salvoArcade, 'powers-off')).toBe(salvoStart);
  expect(config.apply(salvoStart, 'alternate')).toBe('bs:1:');
  expect(config.apply(salvoStart, 'streak')).toBe('bs:2:streak:');
  expect(rulesChooseTurn(rules, salvoStart)).toBe(false);
  expect(
    config.restart(fire(salvoStart, 'salvo/f2+g2+h2+i2+j2').position)
  ).toBe(salvoStart);
});

test('fires one shot per ship afloat and shrinks when own ships sink', () => {
  expect(salvoShotCount(decodeBattleshipPosition(salvoStart))).toBe(5);
  const turn1 = fire(salvoStart, 'salvo/f2+g2+h2+i2+j2');
  expect(turn1.turn).toBe('black');
  expect(turn1.winner).toBeNull();
  const afterTurn1 = decodeBattleshipPosition(turn1.position);
  expect(afterTurn1.shots.white.map((s) => s.outcome)).toEqual([
    'hit',
    'hit',
    'hit',
    'hit',
    'sunk',
  ]);
  expect(salvoShotCount(afterTurn1)).toBe(4);
  expect(
    resolveBattleshipShot(turn1.position, 'salvo/a1+b1+c1+d1+e1', fleets)
  ).toBeNull();
  expect(
    battleshipSetupRules.rejection?.(turn1.position, 'salvo/a1+b1+c1+d1+e1')
  ).toContain('4');

  const turn2 = fire(turn1.position, 'salvo/a9+b9+j9+j10');
  expect(turn2.turn).toBe('white');
  expect(salvoShotCount(decodeBattleshipPosition(turn2.position))).toBe(4);
  expect(
    rules.replay(decodeBattleshipPosition(turn2.position).actions, 2)
  ).toBe(turn2.position);
});

test('stops a salvo immediately upon sinking the final enemy ship', () => {
  const t1 = fire(salvoStart, 'salvo/f2+g2+h2+i2+j2');
  const t2 = fire(t1.position, 'salvo/a2+b2+c2+d2');
  const t3 = fire(t2.position, 'salvo/f4+g4+h4+i4+f6');
  const t4 = fire(t3.position, 'salvo/a4+b4+c4');
  const t5 = fire(t4.position, 'salvo/g6+h6+f8+g8+h8');
  const t6 = fire(t5.position, 'salvo/a6');
  const won = fire(t6.position, 'salvo/f10+g10+a1+a2+a3');
  expect(won.winner).toBe('white');
  const finalState = decodeBattleshipPosition(won.position);
  expect(finalState.shots.white.slice(-2).map((s) => s.cell)).toEqual([
    'f10',
    'g10',
  ]);
  expect(rules.legal(won.position)).toEqual([]);
  expect(canProposeBattleshipShot(won.position, 'salvo/a1+a2+a3+a4+a5')).toBe(
    false
  );
});

test('rejects duplicate, already-targeted, or wrong-count salvo proposals', () => {
  expect(canProposeBattleshipShot(salvoStart, 'salvo/a1+a1+b1+c1+d1')).toBe(
    false
  );
  expect(canProposeBattleshipShot(salvoStart, 'salvo/a1+b1+c1')).toBe(false);
  expect(canProposeBattleshipShot(salvoStart, 'a1')).toBe(false);
  expect(canProposeBattleshipShot(salvoStart, 'salvo/a1+b1+c1+d1+e1')).toBe(
    true
  );
});

test('bots across all difficulties play complete replayable salvo games', () => {
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    const hidden = seededFleets(`salvo-${difficulty}`);
    let position = salvoStart;
    for (let turn = 0; turn < 120; turn += 1) {
      const proposal = chooseBattleshipShot(position, difficulty, () => 0.37);
      if (proposal === null) break;
      expect(canProposeBattleshipShot(position, proposal)).toBe(true);
      const action = present(
        resolveBattleshipShot(position, proposal, hidden),
        'resolved salvo'
      );
      expect(parseRound(action)).not.toBeNull();
      position = present(
        rules.play(position, action, '', []),
        'applied salvo'
      ).position;
    }
    const state = decodeBattleshipPosition(position);
    expect(state.winner).not.toBeNull();
    expect(rules.replay(state.actions, state.actions.length)).toBe(position);
  }
});
