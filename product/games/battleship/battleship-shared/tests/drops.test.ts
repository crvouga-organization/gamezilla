import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { rulesChooseTurn } from '@platform/turn-game-shared/matched-turns';
import { chooseBattleshipShot } from '@product/battleship-shared/battleship-bot';
import { randomFleet } from '@product/battleship-shared/battleship-fleet';
import {
  availablePowers,
  decodeBattleshipPosition,
  encodeBattleshipPosition,
  replayBattleship,
} from '@product/battleship-shared/battleship-position';
import {
  resolveBattleshipShot,
  battleshipRules as rules,
} from '@product/battleship-shared/battleship-rules';
import { parseRound } from '@product/battleship-shared/shot-codec';

const fleets = {
  white:
    'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h',
  black:
    'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h',
};
const dropsStart = encodeBattleshipPosition([], 'drops');
const streakDrops = encodeBattleshipPosition([], 'streak-drops');
const salvoDrops = encodeBattleshipPosition([], 'salvo-drops');
const config = present(rules.configuration, 'options');

function fire(position: string, proposal: string, random?: () => number) {
  const action = present(
    resolveBattleshipShot(
      position,
      proposal,
      fleets,
      random === undefined ? undefined : { random }
    ),
    `legal proposal ${proposal}`
  );
  return present(rules.play(position, action, '', []), 'round');
}

function scripted(values: readonly number[]): () => number {
  let index = 0;
  return () => {
    const next = values[index % values.length] ?? 0;
    index += 1;
    return next;
  };
}

test('powers-drops composes with turn rules, ship spacing, custom boards and restart', () => {
  expect(config.apply('bs:1:', 'powers-drops')).toBe(dropsStart);
  expect(config.apply(dropsStart, 'streak')).toBe(streakDrops);
  expect(config.apply(dropsStart, 'salvo')).toBe(salvoDrops);
  expect(config.apply(salvoDrops, 'no-touch')).toBe(
    encodeBattleshipPosition([], 'salvo-drops-notouch')
  );
  expect(config.apply(dropsStart, 'powers-on')).toBe(
    encodeBattleshipPosition([], 'arcade')
  );
  expect(config.apply(dropsStart, 'powers-off')).toBe('bs:1:');
  expect(config.apply(dropsStart, 'size=8')).toBe('bs:4:8.54332!drops:');
  expect(rulesChooseTurn(rules, dropsStart)).toBe(false);
  expect(rulesChooseTurn(rules, streakDrops)).toBe(true);
  expect(config.restart(fire(dropsStart, 'a1', () => 0.1).position)).toBe(
    dropsStart
  );
});

test('drops mode starts with no powers, spawns ? drops randomly, and grants power-ups when shot', () => {
  const initial = decodeBattleshipPosition(dropsStart);
  expect(availablePowers(initial, 'white')).toEqual([]);
  expect(availablePowers(initial, 'black')).toEqual([]);
  expect(initial.drops).toEqual({ white: null, black: null });
  expect(resolveBattleshipShot(dropsStart, 'row/e5', fleets)).toBeNull();
  expect(rules.legal(dropsStart).some((move) => move.includes('/'))).toBe(
    false
  );

  const afterWhiteFirstShot = fire(dropsStart, 'a1', () => 0.25);
  const s1 = decodeBattleshipPosition(afterWhiteFirstShot.position);
  expect(s1.drops?.white).toBeNull();
  expect(s1.drops?.black).not.toBeNull();
  const blackDrop = present(s1.drops?.black, 'black drop');

  const afterBlackCollects = fire(
    afterWhiteFirstShot.position,
    blackDrop,
    scripted([0.5, 0.35])
  );
  const s2 = decodeBattleshipPosition(afterBlackCollects.position);
  expect(s2.drops?.black).toBeNull();
  expect(s2.drops?.white).not.toBeNull();
  expect(availablePowers(s2, 'black')).toEqual(['pulse']);
  expect(afterBlackCollects.label).toContain('+pulse');

  const whiteDrop = present(s2.drops?.white, 'white drop');
  const afterWhiteCollects = fire(
    afterBlackCollects.position,
    whiteDrop,
    () => 0
  );
  const s3 = decodeBattleshipPosition(afterWhiteCollects.position);
  expect(s3.drops?.white).toBeNull();
  expect(availablePowers(s3, 'white')).toEqual(['row']);

  const afterBlackUsesPulse = fire(
    afterWhiteCollects.position,
    'pulse/e5',
    () => 0.9
  );
  const s4 = decodeBattleshipPosition(afterBlackUsesPulse.position);
  expect(availablePowers(s4, 'black')).toEqual([]);
  expect(
    resolveBattleshipShot(afterBlackUsesPulse.position, 'pulse/f5', fleets)
  ).toBeNull();

  const afterWhiteUsesRow = fire(
    afterBlackUsesPulse.position,
    'row/g2',
    () => 0.9
  );
  const s5 = decodeBattleshipPosition(afterWhiteUsesRow.position);
  expect(availablePowers(s5, 'white')).toEqual([]);
  expect(rules.replay(s5.actions, s5.actions.length)).toBe(
    afterWhiteUsesRow.position
  );
  expect(replayBattleship(s5.actions, 'drops')).toEqual(s5);
});

test('drop spawning is independent of hidden fleet placement for the same random stream', () => {
  const otherBlack =
    'fleet:carrier@a10h;battleship@a8h;cruiser@a6h;submarine@a4h;destroyer@a2h';
  const a1 = resolveBattleshipShot(dropsStart, 'j1', fleets, {
    random: () => 0.42,
  });
  const a2 = resolveBattleshipShot(
    dropsStart,
    'j1',
    { white: fleets.white, black: otherBlack },
    { random: () => 0.42 }
  );
  expect(parseRound(present(a1, 'a1'))?.spawn).toBe(
    parseRound(present(a2, 'a2'))?.spawn
  );
});

test('spending a power on the same turn that hits a ? drop can re-earn a power cleanly', () => {
  const withDrop = encodeBattleshipPosition(
    [
      'drops/single/a1:miss?c4',
      'drops/single/c4:miss*row?e5',
      'drops/single/e5:miss*row?d4',
      'drops/single/a2:miss?f5',
    ],
    'drops'
  );
  const before = decodeBattleshipPosition(withDrop);
  expect(availablePowers(before, 'white')).toEqual(['row']);
  expect(before.drops?.white).toBe('f5');

  const next = fire(withDrop, 'row/g5', () => 0);
  const after = decodeBattleshipPosition(next.position);
  expect(after.drops?.white).toBeNull();
  expect(availablePowers(after, 'white')).toEqual(['row']);
  expect(rules.replay(after.actions, after.actions.length)).toBe(next.position);
});

test('a zero-contact radar clears an unreachable ? drop in its 3x3 halo', () => {
  const pos = encodeBattleshipPosition(
    [
      'drops/single/a1:miss?c4',
      'drops/single/a2:miss?b2',
      'drops/single/b2:miss*radar',
      'drops/single/a3:miss?i9',
    ],
    'drops'
  );
  const next = fire(pos, 'radar/j10', () => 0.9);
  const after = decodeBattleshipPosition(next.position);
  expect(after.drops?.white).toBeNull();
  expect(rules.replay(after.actions, after.actions.length)).toBe(next.position);
});

test('rejects forged pickups, invalid spawns, and drop suffixes outside drops mode', () => {
  const arcade = encodeBattleshipPosition([], 'arcade');
  expect(rules.play(arcade, 'arcade/single/a1:miss?c4', '', [])).toBeNull();
  expect(rules.play(arcade, 'arcade/single/a1:miss*row', '', [])).toBeNull();

  expect(rules.play(dropsStart, 'drops/single/a1:miss*row', '', [])).toBeNull();
  expect(rules.play(dropsStart, 'drops/single/a1:miss?z9', '', [])).toBeNull();
  expect(
    rules.play(
      encodeBattleshipPosition([], '8.432!drops'),
      '8.432!drops/single/a1:miss?i1',
      '',
      []
    )
  ).toBeNull();

  const t1 = fire(dropsStart, 'a1', () => 0.1);
  const blackDrop = present(
    decodeBattleshipPosition(t1.position).drops?.black,
    'black drop'
  );
  expect(
    rules.play(t1.position, `drops/single/${blackDrop}:miss`, '', [])
  ).toBeNull();
  expect(
    rules.play(t1.position, 'drops/single/j10:miss?a1', '', [])
  ).toBeNull();
  const t2 = fire(t1.position, 'j10', () => 0.5);
  expect(rules.play(t2.position, 'drops/single/a2:miss?d4', '', [])).toBeNull();
});

function playBotDropsGame(
  mode: 'drops' | 'streak-drops' | 'salvo-drops' | 'drops-notouch',
  difficulty: 'easy' | 'medium' | 'hard'
) {
  let position = encodeBattleshipPosition([], mode);
  const fleetRand = scripted([0.19, 0.73, 0.41, 0.87, 0.23, 0.61]);
  const hidden = {
    white: randomFleet(fleetRand, position),
    black: randomFleet(fleetRand, position),
  };
  const rand = scripted([0.13, 0.67, 0.29, 0.81, 0.41, 0.05]);
  let sawSpawn = false;
  let sawPickup = false;
  for (let i = 0; i < 200; i += 1) {
    const proposal = chooseBattleshipShot(position, difficulty, rand);
    if (proposal === null) break;
    const action = present(
      resolveBattleshipShot(position, proposal, hidden, {
        review: 'reveal-on-victory',
        random: rand,
      }),
      `resolve ${mode} ${difficulty} ${proposal}`
    );
    const parsed = present(parseRound(action), 'parsed round');
    sawSpawn ||= parsed.spawn !== undefined;
    sawPickup ||= parsed.earned !== undefined;
    position = present(
      rules.play(position, action, '', []),
      'applied drop round'
    ).position;
  }
  const end = decodeBattleshipPosition(position);
  expect(end.winner).not.toBeNull();
  expect(sawSpawn).toBe(true);
  if (difficulty !== 'easy') expect(sawPickup).toBe(true);
  expect(rules.replay(end.actions, end.actions.length)).toBe(position);
  expect(replayBattleship(end.actions, mode)).toEqual(end);
}

test('bots play complete replayable games across drops variants and difficulties', () => {
  for (const mode of [
    'drops',
    'streak-drops',
    'salvo-drops',
    'drops-notouch',
  ] as const) {
    for (const difficulty of ['easy', 'medium', 'hard'] as const) {
      playBotDropsGame(mode, difficulty);
    }
  }
});
