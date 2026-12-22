import { expect, test } from 'bun:test';
import { heartsCompanionTip } from '../src/hearts-companion';

test('Hearts observes the lead, the active trick and the first broken heart', () => {
  expect(heartsCompanionTip('hearts:1:pass:0,0,0,0:-::-', 'black')?.topic).toBe(
    'heartsPass'
  );
  const play = (cards: string) => 'hearts:1:play:0,0,0,0:0:' + cards + ':-';
  expect(heartsCompanionTip(play(''), 'white')?.topic).toBe('heartsLead');
  expect(heartsCompanionTip(play('2C'), 'white')).toBeNull();
  expect(heartsCompanionTip(play('2C'), 'black')?.topic).toBe('heartsFollow');
  expect(heartsCompanionTip(play('2C3C4C5C6C2H'), 'black')).toMatchObject({
    topic: 'heartsRisk',
    urgent: true,
  });
  expect(heartsCompanionTip(play('2C3C4C5C6C2H7C8C'), 'red')?.topic).toBe(
    'heartsVoid'
  );
});

test('use the winning suit and the actual points at stake under each scoring variant', () => {
  const play = 'hearts:1:play:0,0,0,0:0:2C3C4C5C6C2HQS:-';
  expect(heartsCompanionTip(play, 'red')?.message).toContain(
    '6♣ is taking 14 points'
  );
  expect(heartsCompanionTip(play + ':spot', 'red')?.message).toContain(
    '6♣ is taking 27 points'
  );
});

test('infer a void from a public discard and count only hearts already played', () => {
  const prefix = 'hearts:1:play:0,0,0,0:0:2C3C4C5C6C2H7C8C';
  expect(heartsCompanionTip(prefix + ':-', 'red')?.message).toContain(
    'South is out of clubs'
  );
  expect(heartsCompanionTip(prefix + '3H4H5H6H:-', 'black')?.message).toContain(
    '8 hearts left'
  );
  expect(
    heartsCompanionTip('hearts:2:pass:0,0,0,0:-::-', 'white')?.message
  ).toContain('Passing right');
});

// regression: hearts-last-player-tip-ignored-the-hand
test('the tip for a player without the led suit names a card to let go instead', () => {
  const trick = 'hearts:1:play:0,0,0,0:0:2C3C4C5C6C7C8C:-';
  const tip = (hand: string) => heartsCompanionTip(trick, 'red', hand);
  expect(tip('4DTD5HKH')).toMatchObject({
    topic: 'heartsDiscard',
    message:
      "You have no clubs, so this trick can't be yours. K♥ is a good card to let go.",
  });
  expect(tip('4DQS5H')?.message).toContain('Q♠ is a good card to let go');
  expect(tip('4DTD')?.message).toContain('10♦ is a good card to let go');
  expect(tip('9CKCAD')).toMatchObject({
    topic: 'heartsLast',
    message:
      'You play last and no points are down. K♣ is a safe high card to use up.',
  });
});

test('every last-player tip names only a card the player holds and may play', () => {
  const spades = (hand: string, led = '2S3SKS') =>
    heartsCompanionTip(
      'hearts:1:play:0,0,0,0:0:2C3C4C5C' + led + ':-',
      'red',
      hand
    );
  expect(spades('4SQS')?.message).toBe(
    'K♠ beats Q♠, so you can let go of your queen now.'
  );
  expect(spades('QS', '2S3S4S')?.message).toBe(
    'Q♠ is your only spade, so it has to go here.'
  );
  expect(spades('5SQSAS', '2S3S4S')?.message).toContain('A♠ is a safe');
});

test('a costly trick never asks for a lower card the player does not have', () => {
  const trick = 'hearts:1:play:0,0,0,0:0:2C3C4C5C6C2H7C:-';
  expect(heartsCompanionTip(trick, 'red', '8CKC')?.message).toBe(
    '7♣ is taking 1 point, and all your clubs are higher.'
  );
  expect(heartsCompanionTip(trick, 'red', '8C2D')?.topic).toBe('heartsRisk');
  expect(heartsCompanionTip(trick, 'red', '9D2D')?.topic).toBe('heartsDiscard');
});

test('a tip without the hand stays true for every hand', () => {
  const trick = 'hearts:1:play:0,0,0,0:0:2C3C4C5C6C7C8C:-';
  for (const hand of [undefined, null, ''])
    expect(heartsCompanionTip(trick, 'red', hand)?.message).toBe(
      'Follow clubs if you can. 8♣ is winning so far.'
    );
});
