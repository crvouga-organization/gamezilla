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
