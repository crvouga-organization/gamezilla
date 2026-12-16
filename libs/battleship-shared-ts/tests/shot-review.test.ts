import { expect, test } from 'bun:test';
import {
  encodeBattleshipPosition,
  readBattleshipPosition,
} from '@libs/battleship-shared-ts/battleship-position';
import {
  initPracticeSession,
  stepPracticeSession,
  undoPracticeSession,
} from '@libs/battleship-shared-ts/battleship-practice';
import { battleshipRules } from '@libs/battleship-shared-ts/battleship-rules';
import {
  evaluateBattleshipShot,
  suggestBattleshipShot,
} from '@libs/battleship-shared-ts/battleship-shot-review';
import { present } from '@pkgs/assert-root-shared-ts/present';

test('flags dead pockets and recommends valid open lanes', () => {
  const pos = encodeBattleshipPosition([
    'b1:miss',
    'j1:miss',
    'a2:miss',
    'j2:miss',
  ]);
  const diagnosis = present(
    evaluateBattleshipShot(pos, 'a1:miss'),
    'evaluateBattleshipShot'
  );
  expect(diagnosis.defect).toBe('dead-pocket');
  expect(diagnosis.grade).toBe('mistake');
  expect(diagnosis.topic).toBe('fleetSearch');
  expect(diagnosis.bestProposal).not.toBe('a1');
});

test('flags ignoring unresolved hits and missed aligned lines', () => {
  const loneHit = encodeBattleshipPosition(['e5:hit', 'a1:miss']);
  const ignored = present(
    evaluateBattleshipShot(loneHit, 'j10:miss'),
    'evaluateBattleshipShot'
  );
  expect(ignored.defect).toBe('ignored-hit');
  expect(ignored.grade).toBe('mistake');
  expect(ignored.topic).toBe('fleetHit');
  expect(['d5', 'f5', 'e4', 'e6']).toContain(ignored.bestProposal);

  const aligned = encodeBattleshipPosition([
    'e5:hit',
    'a1:miss',
    'f5:hit',
    'a2:miss',
  ]);
  const missedLine = present(
    evaluateBattleshipShot(aligned, 'e4:miss'),
    'evaluateBattleshipShot'
  );
  expect(missedLine.defect).toBe('missed-line');
  expect(missedLine.grade).toBe('mistake');
  expect(missedLine.topic).toBe('fleetLine');
  expect(['d5', 'g5']).toContain(missedLine.bestProposal);
});

test('grades wasted vs high-value arcade powers and provides suggestions', () => {
  const cornerBoxed = encodeBattleshipPosition(
    [
      'combo/single/i10:miss',
      'combo/single/j1:miss',
      'combo/single/j9:miss',
      'combo/single/j2:miss',
    ],
    'combo'
  );
  const wasted = present(
    evaluateBattleshipShot(cornerBoxed, 'combo/pulse/j10:miss'),
    'wasted pulse'
  );
  expect(wasted.defect).toBe('dead-pocket');
  expect(wasted.grade).toBe('mistake');

  const rich = present(
    evaluateBattleshipShot(
      'bs:2:combo:',
      'combo/pulse/e5:hit+d5:hit+f5:miss+e4:miss+e6:miss'
    ),
    'strong pulse'
  );
  expect(rich.defect).toBeNull();
  expect(['great', 'best']).toContain(rich.grade);

  const aligned = encodeBattleshipPosition([
    'e5:hit',
    'a1:miss',
    'f5:hit',
    'a2:miss',
  ]);
  const suggestion = present(
    suggestBattleshipShot(aligned),
    'suggestBattleshipShot'
  );
  expect(suggestion.alignedHits).toBe(true);
  expect(['d5', 'g5']).toContain(suggestion.action);
});

test('practice session builds consistent fleets, advances steps, and undoes cleanly', () => {
  const mid = encodeBattleshipPosition([
    'e5:hit',
    'a1:miss',
    'f5:sunk:destroyer:e5+f5',
    'a2:miss',
  ]);
  const initial = initPracticeSession(mid, 42);
  const next = present(
    stepPracticeSession({
      session: initial,
      before: mid,
      proposal: 'c3',
      goal: 'd4',
    }),
    'stepPracticeSession'
  );
  const parsed = present(
    readBattleshipPosition(next.state),
    'readBattleshipPosition'
  );
  expect(parsed.shots.white.some((s) => s.cell === 'c3')).toBe(true);
  const undone = present(
    undoPracticeSession(next, 'white'),
    'undoPracticeSession'
  );
  expect(undone.state).toBe(mid);
  expect(battleshipRules.moves(next.state, '', parsed.actions)).toHaveLength(5);
});
