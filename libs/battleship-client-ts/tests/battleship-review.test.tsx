import { afterEach, expect, test } from 'bun:test';
import { BattleshipBoard } from '@libs/battleship-client-ts/battleship-board';
import { BattleshipStudy } from '@libs/battleship-client-ts/battleship-review';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

afterEach(cleanup);

const FLEET =
  'fleet:carrier@c3h;battleship@a5h;cruiser@a7h;submarine@a9h;destroyer@j1v';

test('highlights suggested single and row targets via data-goal and renders Study hints', () => {
  const [suggested, setSuggested] = createSignal<string | null>('e5');
  renderBoard(() => (
    <BattleshipBoard
      position={encodeBattleshipPosition(['a1:miss', 'b1:miss'])}
      orientation="white"
      interactive
      sound={false}
      syncKey={0}
      setup={FLEET}
      hand={null}
      committed={[]}
      commitment={null}
      testId="goalboard"
      suggested={suggested()}
      onAction={() => undefined}
    />
  ));
  expect(byTestId('goalboard-target-e5')).toHaveAttribute('data-goal', 'true');
  expect(byTestId('goalboard-target-a1').getAttribute('data-goal')).toBeNull();
  setSuggested('row/e5');
  flush();
  for (const id of ['d5', 'e5', 'f5']) {
    expect(byTestId(`goalboard-target-${id}`)).toHaveAttribute(
      'data-goal',
      'true'
    );
  }

  renderBoard(() => <BattleshipStudy onExit={() => undefined} />);
  expect(
    document.querySelector('[data-testid="rematch-board-target-grid"]')
  ).not.toBeNull();
  fireEvent.click(byTestId('rematch-hint'));
  flush();
  expect(
    document.querySelectorAll(
      '[data-testid="rematch-board-target-grid"] [data-goal="true"]'
    ).length
  ).toBeGreaterThan(0);
});

test('arcade 2-step preserves hit, miss, and sunk icons without water masking', () => {
  const pos = [
    'combo/single/b1:hit',
    'combo/single/b2:sunk:destroyer',
    'combo/single/a3:hit',
    'combo/single/a1:miss',
    'combo/single/j1:miss',
  ].join(',');
  renderBoard(() => (
    <BattleshipBoard
      position={`bs:2:combo:${pos}`}
      orientation="white"
      interactive
      sound={false}
      syncKey={0}
      setup={FLEET}
      hand={null}
      committed={[]}
      commitment={null}
      testId="unmasked"
      onAction={() => undefined}
    />
  ));
  fireEvent.click(byTestId('unmasked-target-a2'));
  flush();
  expect(byTestId('unmasked-target-a1')).toHaveAttribute('data-tone', 'quiet');
  expect(byTestId('unmasked-target-a1').textContent).toBe('○');
  expect(byTestId('unmasked-target-a3')).toHaveAttribute('data-tone', 'alert');
  expect(byTestId('unmasked-target-a3').textContent).toBe('✕');
  expect(byTestId('unmasked-target-b2')).toHaveAttribute(
    'data-tone',
    'critical'
  );
  expect(byTestId('unmasked-target-b2').textContent).toBe('✖');
});

test('distinguishes queued shots and multi-shot sweeps from single aim markers', () => {
  const [position, setPosition] = createSignal('bs:2:combo:');
  const [interactive, setInteractive] = createSignal(true);
  renderBoard(() => (
    <BattleshipBoard
      position={position()}
      orientation="white"
      interactive={interactive()}
      sound={false}
      syncKey={0}
      setup={FLEET}
      hand={null}
      committed={[]}
      commitment={null}
      testId="markers"
      onAction={() => undefined}
    />
  ));
  fireEvent.click(byTestId('markers-target-d5'));
  fireEvent.click(byTestId('markers-target-e5'));
  flush();
  expect(byTestId('markers-target-d5')).toHaveAttribute(
    'data-emphasis',
    'preview'
  );
  expect(byTestId('markers-target-d5').textContent).toBe('↔');
  fireEvent.click(byTestId('markers-target-d5'));
  flush();

  fireEvent.click(byTestId('markers-target-f6'));
  fireEvent.click(byTestId('markers-target-f6'));
  flush();
  expect(byTestId('markers-target-f6').textContent).toBe('◎');
  expect(
    byTestId('markers-target-f6').getAttribute('data-identity')
  ).toBeNull();

  setPosition('bs:2:combo:combo/single/f6:miss');
  setInteractive(false);
  flush();
  fireEvent.click(byTestId('markers-target-g7'));
  fireEvent.click(byTestId('markers-target-g7'));
  flush();
  expect(byTestId('markers-target-g7')).toHaveAttribute(
    'data-emphasis',
    'preview'
  );
  expect(byTestId('markers-target-g7')).toHaveAttribute('data-identity', 'two');
  expect(byTestId('markers-target-g7').textContent).toBe('◇');
});
