import { afterEach, expect, test } from 'bun:test';
import {
  BattleshipBoard,
  LOCK_ON_MS,
  TURN_TRANSITION_MS,
} from '@libs/battleship-client-ts/battleship-board';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

afterEach(cleanup);

const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

function boardFocus(panel: 'own' | 'target'): string | null {
  return (
    document
      .querySelector(
        `[data-panel="${panel}"] [data-component="BattleshipWholeBoard"]`
      )
      ?.getAttribute('data-focus') ?? null
  );
}

function mountMatch(
  options: {
    readonly width?: number;
    readonly position?: string;
    readonly interactive?: boolean;
    readonly setup?: string | null;
  } = {}
) {
  const [position, setPosition] = createSignal(
    options.position ?? encodeBattleshipPosition([])
  );
  const [interactive, setInteractive] = createSignal(
    options.interactive ?? true
  );
  const actions: string[] = [];
  const view = renderBoard(
    () => (
      <BattleshipBoard
        position={position()}
        orientation="white"
        interactive={interactive()}
        sound={false}
        syncKey={0}
        setup={options.setup === undefined ? FLEET : options.setup}
        hand={null}
        committed={[]}
        commitment={null}
        testId="pace"
        onAction={(action) => actions.push(action)}
      />
    ),
    options.width ?? 390
  );
  const selected = () =>
    byTestId('pace-view-panels').getAttribute('data-selected');
  return {
    actions,
    clock: view.clock,
    selected,
    setTurn: (nextPosition: string, myTurn: boolean) => {
      setPosition(nextPosition);
      setInteractive(myTurn);
      flush();
    },
  };
}

for (const width of [390, 2560]) {
  test(`pauses after each shot before shifting focus between boards at ${width}px`, () => {
    const match = mountMatch({ width });
    expect(match.selected()).toBe('target');
    expect(boardFocus('target')).toBe('active');
    expect(boardFocus('own')).toBe('resting');

    fireEvent.click(byTestId('pace-target-e5'));
    match.clock.advance(LOCK_ON_MS);
    flush();
    expect(match.actions).toEqual(['e5']);

    match.setTurn(encodeBattleshipPosition(['e5:miss']), false);
    expect(match.selected()).toBe('target');
    expect(boardFocus('target')).toBe('active');
    expect(boardFocus('own')).toBe('resting');

    match.clock.advance(TURN_TRANSITION_MS - 1);
    flush();
    expect(match.selected()).toBe('target');

    match.clock.advance(1);
    flush();
    expect(match.selected()).toBe('own');
    expect(boardFocus('own')).toBe('active');
    expect(boardFocus('target')).toBe('resting');

    match.setTurn(encodeBattleshipPosition(['e5:miss', 'a1:hit']), true);
    expect(match.selected()).toBe('own');
    expect(boardFocus('own')).toBe('active');
    expect(byTestId('pace-own-a1').hasAttribute('data-shot-arrived')).toBe(
      true
    );
    expect(byTestId('pace-target-f6').getAttribute('aria-disabled')).toBe(
      'true'
    );

    match.clock.advance(TURN_TRANSITION_MS - 1);
    flush();
    expect(match.selected()).toBe('own');

    match.clock.advance(1);
    flush();
    expect(match.selected()).toBe('target');
    expect(boardFocus('target')).toBe('active');
    expect(boardFocus('own')).toBe('resting');
    expect(byTestId('pace-target-f6').getAttribute('aria-disabled')).toBe(
      'false'
    );
  });
}

test('a fast rival reply during the initial pause still shows own waters before returning to target', () => {
  const match = mountMatch();
  match.setTurn(encodeBattleshipPosition(['e5:miss']), false);
  expect(match.selected()).toBe('target');

  match.clock.advance(TURN_TRANSITION_MS / 2);
  match.setTurn(encodeBattleshipPosition(['e5:miss', 'c3:miss']), true);
  expect(match.selected()).toBe('target');
  expect(byTestId('pace-target-f6').getAttribute('aria-disabled')).toBe('true');

  match.clock.advance(TURN_TRANSITION_MS / 2);
  flush();
  expect(match.selected()).toBe('own');
  expect(boardFocus('own')).toBe('active');

  match.clock.advance(TURN_TRANSITION_MS);
  flush();
  expect(match.selected()).toBe('target');
  expect(byTestId('pace-target-f6').getAttribute('aria-disabled')).toBe(
    'false'
  );
});

test('manually switching to target during the return pause lets the player fire immediately', () => {
  const match = mountMatch({
    position: encodeBattleshipPosition(['e5:miss']),
    interactive: false,
  });
  expect(match.selected()).toBe('own');

  match.setTurn(encodeBattleshipPosition(['e5:miss', 'b2:miss']), true);
  expect(match.selected()).toBe('own');
  expect(byTestId('pace-target-f6').getAttribute('aria-disabled')).toBe('true');

  fireEvent.click(byTestId('pace-view-target'));
  flush();
  expect(match.selected()).toBe('target');
  expect(byTestId('pace-target-f6').getAttribute('aria-disabled')).toBe(
    'false'
  );
  fireEvent.click(byTestId('pace-target-f6'));
  match.clock.advance(LOCK_ON_MS);
  flush();
  expect(match.actions).toEqual(['f6']);
});

test('queueing a shot during the post-move pause keeps focus on target and locks on when the turn returns', () => {
  const match = mountMatch();
  match.setTurn(encodeBattleshipPosition(['e5:miss']), false);
  expect(match.selected()).toBe('target');

  fireEvent.click(byTestId('pace-target-d5'));
  flush();
  expect(byTestId('pace-queued').textContent).toContain(
    'D5 is queued for your turn'
  );

  match.clock.advance(TURN_TRANSITION_MS * 2);
  flush();
  expect(match.selected()).toBe('target');

  match.setTurn(encodeBattleshipPosition(['e5:miss', 'b2:miss']), true);
  expect(match.selected()).toBe('target');
  expect(byTestId('pace-lock-on').textContent).toContain('Locking on D5');
  match.clock.advance(LOCK_ON_MS);
  flush();
  expect(match.actions).toEqual(['d5']);
});

test('keeping the turn on a streak hit does not pause or switch away from target', () => {
  const match = mountMatch({
    position: encodeBattleshipPosition([], 'streak'),
    interactive: true,
  });
  match.setTurn(encodeBattleshipPosition(['f10:hit'], 'streak'), true);
  match.clock.advance(TURN_TRANSITION_MS * 2);
  flush();
  expect(match.selected()).toBe('target');
  expect(byTestId('pace-target-g10').getAttribute('aria-disabled')).toBe(
    'false'
  );
});

test('finished games and spectators clear live focus emphasis', () => {
  const spectator = mountMatch({ setup: null, interactive: false });
  expect(boardFocus('own')).toBeNull();
  expect(boardFocus('target')).toBeNull();
  expect(spectator.selected()).toBe('own');
});
