import { expect, test } from 'bun:test';
import { heartsCoachTip } from '../src/hearts-coach';

test('Hearts observes the lead, the active trick and the first broken heart', () => {
  expect(heartsCoachTip('hearts:1:pass:0,0,0,0:-::-', 'black')?.topic).toBe(
    'heartsPass'
  );
  const play = (cards: string) => 'hearts:1:play:0,0,0,0:0:' + cards + ':-';
  expect(heartsCoachTip(play(''), 'white')?.topic).toBe('heartsLead');
  expect(heartsCoachTip(play('2C'), 'white')).toBeNull();
  expect(heartsCoachTip(play('2C'), 'black')?.topic).toBe('heartsFollow');
  expect(heartsCoachTip(play('2C3C4C5C6C2H'), 'black')).toMatchObject({
    topic: 'heartsRisk',
    urgent: true,
  });
  expect(heartsCoachTip(play('2C3C4C5C6C2H7C8C'), 'red')?.topic).toBe(
    'heartsBroken'
  );
});

test('use the winning suit and the actual points at stake under each scoring variant', () => {
  const play = 'hearts:1:play:0,0,0,0:0:2C3C4C5C6C2HQS:-';
  expect(heartsCoachTip(play, 'red')?.message).toContain(
    '6♣ is taking 14 points'
  );
  expect(heartsCoachTip(play + ':spot', 'red')?.message).toContain(
    '6♣ is taking 27 points'
  );
});

test('infer a void from a public discard and count only hearts already played', () => {
  const prefix = 'hearts:1:play:0,0,0,0:0:2C3C4C5C6C2H7C8C';
  expect(heartsCoachTip(prefix + ':-', 'red')?.message).toContain(
    'South is out of clubs'
  );
  expect(heartsCoachTip(prefix + '3H4H5H6H:-', 'black')?.message).toContain(
    '8 hearts left'
  );
  expect(
    heartsCoachTip('hearts:2:pass:0,0,0,0:-::-', 'white')?.message
  ).toContain('Passing right');
});
