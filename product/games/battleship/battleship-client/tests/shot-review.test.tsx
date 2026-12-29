import { expect, test } from 'bun:test';
import { BattleshipBoard } from '@product/battleship-client/battleship-board';
import { battleshipRules } from '@product/battleship-shared/battleship-rules';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { renderBoard } from './render';

const fleet =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

function replay(actions: string[], setup: string | null = null) {
  const [ply, seek] = createSignal(actions.length);
  const view = renderBoard(() => (
    <BattleshipBoard
      position={battleshipRules.replay(actions, ply())}
      orientation="black"
      replay
      interactive={false}
      setup={setup}
      sound={false}
      syncKey={0}
      hand={null}
      committed={[]}
      commitment={null}
      testId="replay"
      onAction={() => {
        throw new Error('Cannot fire during review');
      }}
    />
  ));
  fireEvent.click(view.getByRole('button', { name: 'Compare shots' }));
  flush();
  return {
    view,
    text: () => view.getByRole('dialog').textContent,
    goTo(step: number) {
      seek(step);
      flush();
    },
  };
}

test('a replay with a private fleet allows comparison on the opponent’s turn', () => {
  const { text } = replay(['a9:hit', 'j10:miss'], fleet);
  expect(text()).toContain('Round 2 · Red fleet · Single · J10 miss');
  expect(text()).not.toMatch(/fleet:|Carrier|Submarine/);
});

test('classic review forgets later sinks and shots when seeking, even with a private setup', () => {
  const { view, text, goTo } = replay(
    ['a9:hit', 'j10:miss', 'b9:sunk:destroyer:a9+b9'],
    fleet
  );
  expect(text()).toContain('Blue fleet · 100% hit rate');
  expect(text()).toContain('2 hits · 0 misses · 1 sunk');
  expect(text()).toContain('Red fleet · 0% hit rate');
  expect(text()).toContain('0 hits · 1 miss · 0 sunk');
  expect(text()).toContain(
    'Round 3 · Blue fleet · Single · B9 sank the Destroyer'
  );
  expect(text()).not.toMatch(/Carrier|Submarine|Cruiser|fleet:|A1/);
  goTo(1);
  expect(text()).toContain('1 hit · 0 misses · 0 sunk');
  expect(text()).toContain('No shots fired');
  expect(text()).toContain('Round 1 · Blue fleet · Single · A9 hit');
  expect(text()).not.toMatch(/Destroyer|J10|B9|Round 3/);
  goTo(0);
  expect(view.queryByRole('dialog')).toBeNull();
  expect(view.queryByRole('button', { name: 'Compare shots' })).toBeNull();
});

test('streak review credits consecutive hits to the shooter and never assigns an unsunk ship', () => {
  const { text, view } = replay([
    'streak/single/a1:hit',
    'streak/single/b1:hit',
  ]);
  expect(text()).toContain('Round 2 · Blue fleet · Single · B1 hit');
  expect(text()).toContain('2 hits · 0 misses · 0 sunk');
  expect(text()).not.toMatch(/Carrier|Destroyer|Red fleet ·/);
  fireEvent.click(view.getByTestId('replay-review-close'));
  flush();
  expect(view.queryByRole('dialog')).toBeNull();
});

test('arcade review compares cells across volleys and lists only recorded power-up outcomes', () => {
  const { text, goTo } = replay([
    'arcade/pulse/g6:hit+h6:hit+f6:sunk:cruiser+g7:miss+g5:miss',
    'arcade/column/a1:hit+a2:miss',
    'arcade/row/i6:miss+j6:miss',
  ]);
  expect(text()).toContain('Blue fleet · 43% hit rate');
  expect(text()).toContain('3 hits · 4 misses · 1 sunk');
  expect(text()).toContain('Cruiser');
  expect(text()).toContain('Red fleet · 50% hit rate');
  expect(text()).toContain('Round 3 · Blue fleet · Row · I6 miss · J6 miss');
  goTo(2);
  expect(text()).toContain('Round 2 · Red fleet · Column · A1 hit · A2 miss');
  goTo(1);
  expect(text()).toContain('Blue fleet · 60% hit rate');
  expect(text()).toContain(
    'Pulse · G6 hit · H6 hit · F6 sank the Cruiser · G7 miss · G5 miss'
  );
  expect(text()).not.toMatch(/A1|I6|J6|Column|Row/);
});

test('combo review keeps the correct shooter after a mixed salvo', () => {
  const { text } = replay([
    'combo/row/a1:hit+b1:miss',
    'combo/single/a2:sunk:destroyer',
  ]);
  expect(text()).toContain('Blue fleet · 67% hit rate');
  expect(text()).toContain('2 hits · 1 miss · 1 sunk');
  expect(text()).toContain(
    'Round 2 · Blue fleet · Single · A2 sank the Destroyer'
  );
  expect(text()).toContain('No shots fired');
});

test('review names salvo and radar rounds from the same public record', () => {
  const { text, goTo } = replay([
    'salvo-arcade/salvo/a1:hit+b1:miss+c1:miss+d1:miss+e1:miss',
    'salvo-arcade/radar/g2:hit@3',
  ]);
  expect(text()).toContain('Round 2 · Red fleet · Radar 3×3 · G2 hit');
  goTo(1);
  expect(text()).toContain('Round 1 · Blue fleet · Salvo · A1 hit · B1 miss');
});
