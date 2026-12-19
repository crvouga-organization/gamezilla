import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  decodeBattleshipPosition,
  readBattleshipPosition,
} from '../src/battleship-position';

import { battleshipRecord } from '../src/battleship-record';
import { revealedFleets } from '../src/battleship-reveal';
import {
  battleshipRules,
  resolveBattleshipShot,
} from '../src/battleship-rules';
import {
  shotStats,
  shotsThrough,
  shotTimeline,
} from '../src/battleship-timeline';

test('review respects bonus turns and distinguishes hits from misses', () => {
  const game = decodeBattleshipPosition(
    'bs:2:streak:streak/single/a1:hit,streak/single/c1:miss,streak/single/a1:miss'
  );
  const events = shotTimeline(game);
  expect(events.map((e) => e.side)).toEqual(['white', 'white', 'black']);
  expect(shotsThrough(events, 2).black).toEqual([]);
  expect(shotStats(game.shots.white)).toEqual({
    shots: 2,
    hits: 1,
    accuracy: 50,
    misses: 1,
    sunk: 0,
    shotsPerSink: null,
  });
});
test('shots per sinking counts only shots actually resolved through the replay cursor', () => {
  const shots = decodeBattleshipPosition(
    'bs:2:streak:streak/single/a1:hit,streak/single/b1:sunk:destroyer,streak/single/c1:miss'
  ).shots.white;
  expect(shotStats(shots.slice(0, 1)).shotsPerSink).toBeNull();
  expect(shotStats(shots.slice(0, 2)).shotsPerSink).toBe(2);
  expect(shotStats(shots).shotsPerSink).toBe(3);
});
test('replay can stop inside a salvo', () => {
  const game = decodeBattleshipPosition(
    'bs:3:salvo:salvo/salvo/a1:hit+b1:hit+c1:miss+d1:miss+e1:miss'
  );
  const events = shotTimeline(game);
  expect(events).toHaveLength(5);
  expect(shotStats(shotsThrough(events, 2).white).accuracy).toBe(100);
  expect(shotStats(shotsThrough(events, 0).white).accuracy).toBe(0);
});

test('only a confirmed victory reveals layouts, with old replays still readable', () => {
  const fleet =
    'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';
  const setups = { white: fleet, black: fleet };
  let position = 'bs:2:streak:';
  const targets = 'a1 b1 c1 d1 e1 a3 b3 c3 d3 a5 b5 c5 a7 b7 c7 a9 b9'.split(
    ' '
  );
  for (const cell of targets) {
    const action = present(
      resolveBattleshipShot(position, cell, setups, 'reveal-on-victory'),
      'action'
    );
    expect(action.includes('~')).toBe(cell === 'b9');
    position = present(
      battleshipRules.play(position, action, '', []),
      'play'
    ).position;
  }
  const actions = decodeBattleshipPosition(position).actions;
  expect(battleshipRules.replay(actions, 16)).not.toContain('~');
  expect(battleshipRules.replay(actions, 17)).toBe(position);
  expect(
    battleshipRecord(position, '', {
      participants: [],
      outcome: 'white',
      reason: 'fleet sunk',
      timeControl: null,
    })
  ).not.toContain('~');
  expect(
    revealedFleets(decodeBattleshipPosition(position))?.white
  ).toHaveLength(5);
  expect(readBattleshipPosition(position.split('~')[0] ?? '')?.winner).toBe(
    'white'
  );
  expect(
    readBattleshipPosition(
      'bs:1:a1:hit~' + position.split('~').slice(1).join('~')
    )
  ).toBeNull();
  expect(
    readBattleshipPosition(position.replace('~a1h.a3h', '~a1h.a1h'))
  ).toBeNull();
});
