import { describe, expect, test } from 'bun:test';
import type {
  GameCueMover,
  TableCue,
} from '@platform/turn-game-shared/game-cue';
import { DECK } from '@product/hearts-shared/hearts-cards';
import { heartsCues } from '@product/hearts-shared/hearts-cues';

const MOVERS: readonly GameCueMover[] = ['viewer', 'opponent', 'watcher'];

const playing = (plays: string) => `hearts:1:play:0,0,0,0:0:${plays}:-`;
const lastDealPlays = DECK.slice(0, 51).join('');
const allDealPlays = DECK.join('');

const TRANSITIONS: readonly {
  readonly name: string;
  readonly before: string;
  readonly after: string;
  readonly cues: readonly TableCue[];
}[] = [
  {
    name: 'confirming the pass',
    before: 'hearts:1:pass:0,0,0,0:-::-',
    after: playing(''),
    cues: ['card-pass'],
  },
  {
    name: 'the opening card',
    before: playing(''),
    after: playing('2C'),
    cues: ['card-play'],
  },
  {
    name: 'the third card of a trick',
    before: playing('2C3C'),
    after: playing('2C3C4C'),
    cues: ['card-play'],
  },
  {
    name: 'the card that completes a trick',
    before: playing('2C3C4C'),
    after: playing('2C3C4C5C'),
    cues: ['card-play', 'trick-taken'],
  },
  {
    name: 'the first heart',
    before: playing('2C3C4C5C6C'),
    after: playing('2C3C4C5C6C2H'),
    cues: ['card-play', 'hearts-broken'],
  },
  {
    name: 'a later heart',
    before: playing('2C3C4C5C6C2H'),
    after: playing('2C3C4C5C6C2H3H'),
    cues: ['card-play'],
  },
  {
    name: 'a first heart that completes a trick',
    before: playing('2C3C4C5C6C7C8C'),
    after: playing('2C3C4C5C6C7C8C9H'),
    cues: ['card-play', 'hearts-broken', 'trick-taken'],
  },
  {
    name: 'the queen of spades dropped mid-trick',
    before: playing('2C3C4C5C6C'),
    after: playing('2C3C4C5C6CQS'),
    cues: ['card-play', 'queen-of-spades'],
  },
  {
    name: 'the queen of spades completing a trick',
    before: playing('2C3C4C5C6C7C8C'),
    after: playing('2C3C4C5C6C7C8CQS'),
    cues: ['card-play', 'queen-of-spades', 'trick-taken'],
  },
  {
    name: 'the last card of a deal',
    before: playing(lastDealPlays),
    after: 'hearts:2:pass:5,6,7,8:-::5,6,7,8',
    cues: ['card-play', 'trick-taken', 'card-deal'],
  },
  {
    name: 'the last card before a deal that is held',
    before: `hearts:3:play:0,0,0,0:0:${lastDealPlays}:-`,
    after: 'hearts:4:play:5,6,7,8:2::5,6,7,8',
    cues: ['card-play', 'trick-taken', 'card-deal'],
  },
  {
    name: 'the last card of a deal that shoots the moon',
    before: playing(lastDealPlays),
    after: 'hearts:2:pass:0,26,26,26:-::0,26,26,26',
    cues: ['card-play', 'trick-taken', 'shoot-the-moon', 'card-deal'],
  },
  {
    name: 'the last card of the match',
    before: playing(lastDealPlays),
    after: 'hearts:1:done:100,20,30,40:-::5,6,7,8',
    cues: ['card-play', 'trick-taken'],
  },
  {
    name: 'resolving a shoot-the-moon choice into the next deal',
    before: `hearts:1:moon:0,0,0,0:0:${allDealPlays}:-:mchoice`,
    after: 'hearts:2:pass:0,26,26,26:-::0,26,26,26:mchoice',
    cues: ['shoot-the-moon', 'card-deal'],
  },
  {
    name: 'resolving a shoot-the-moon choice that ends the match',
    before: `hearts:1:moon:0,80,80,80:0:${allDealPlays}:-:mchoice`,
    after: 'hearts:1:done:0,106,106,106:-::0,26,26,26:mchoice',
    cues: ['shoot-the-moon'],
  },
];

describe('hearts cues', () => {
  for (const mover of MOVERS)
    for (const { name, before, after, cues } of TRANSITIONS)
      test(`${name} for the ${mover}`, () => {
        expect(heartsCues({ before, after, action: null, mover })).toEqual(
          cues
        );
      });

  test('a position that did not change makes no cue', () => {
    const position = playing('2C3C');
    expect(
      heartsCues({
        before: position,
        after: position,
        action: null,
        mover: 'viewer',
      })
    ).toEqual([]);
  });

  test('a first position makes no cue', () => {
    expect(
      heartsCues({
        before: null,
        after: playing('2C'),
        action: null,
        mover: 'watcher',
      })
    ).toEqual([]);
  });

  test('a position that is not hearts makes no cue', () => {
    expect(
      heartsCues({
        before: 'c4:1:',
        after: 'c4:1:3',
        action: '3',
        mover: 'viewer',
      })
    ).toEqual([]);
  });
});
