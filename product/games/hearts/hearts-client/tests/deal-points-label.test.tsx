import { expect, test } from 'bun:test';
import { HeartsBoard } from '@libs/hearts-client-ts/hearts-board';
import { byTestId, renderBoard } from './render';

// regression: hearts-taken-score-unit-ambiguous
test('the queen-bearing trick labels thirteen as this deal’s points beside the cumulative score', () => {
  renderBoard(() => (
    <HeartsBoard
      position="hearts:4:play:10,20,30,40:0:2C3C4C5CQSKSAS2S:-"
      orientation="white"
      interactive={false}
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      testId="hearts"
      onAction={() => {
        throw new Error('Reading a score must not play');
      }}
    />
  ));
  const west = byTestId('hearts-seat-black');
  expect(west.textContent).toContain('Score 20');
  expect(west.textContent).toContain('This deal +13');
  expect(west.textContent).toContain('This trick +13');
  expect(west.textContent).not.toContain('Taken 13');
});

// regression: hearts-deal-points-fact-appears-after-pass
test('each seat already shows this deal’s points while passing so trick play adds no line', () => {
  renderBoard(() => (
    <HeartsBoard
      position="hearts:1:pass:0,0,0,0:-::-"
      orientation="white"
      interactive={false}
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      testId="hearts"
      onAction={() => {
        throw new Error('Reading a score must not play');
      }}
    />
  ));
  for (const side of ['white', 'black', 'red', 'blue']) {
    const seat = byTestId(`hearts-seat-${side}`);
    expect(seat.textContent).toContain('13 cards');
    expect(seat.textContent).toContain('Score 0');
    expect(seat.textContent).toContain('This deal +0');
  }
});
