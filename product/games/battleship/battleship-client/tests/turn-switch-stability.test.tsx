import { afterEach, expect, test } from 'bun:test';
import {
  BattleshipBoard,
  LOCK_ON_MS,
} from '@product/battleship-client/battleship-board';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

afterEach(cleanup);

const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

const MIDGAME = encodeBattleshipPosition(['f10:hit', 'a2:miss']);
const WON_SHOTS = [
  'f2:hit',
  'a2:miss',
  'g2:hit',
  'b2:miss',
  'h2:hit',
  'c2:miss',
  'i2:hit',
  'd2:miss',
  'j2:sunk:carrier',
  'e2:miss',
  'f4:hit',
  'f2:miss',
  'g4:hit',
  'g2:miss',
  'h4:hit',
  'h2:miss',
  'i4:sunk:battleship',
  'i2:miss',
  'f6:hit',
  'j2:miss',
  'g6:hit',
  'a4:miss',
  'h6:sunk:cruiser',
  'b4:miss',
  'f8:hit',
  'c4:miss',
  'g8:hit',
  'd4:miss',
  'h8:sunk:submarine',
  'e4:miss',
  'f10:hit',
  'f4:miss',
  'g10:sunk:destroyer',
] as const;

test('active seated play keeps the confirmation slot mounted across turn switches', () => {
  const [interactive, setInteractive] = createSignal(true);
  renderBoard(
    () => (
      <BattleshipBoard
        position={MIDGAME}
        orientation="white"
        interactive={interactive()}
        sound={false}
        syncKey={0}
        setup={FLEET}
        hand={null}
        committed={[]}
        commitment={null}
        testId="turns"
        onAction={() => undefined}
      />
    ),
    1440
  );

  const slot = () =>
    document.querySelector('[data-component="BattleshipConfirmationSlot"]');
  expect(slot()).not.toBeNull();
  expect(
    document.querySelector('[data-testid="turns-confirmation"]')
  ).not.toBeNull();
  expect(document.querySelector('[data-testid="turns-hint"]')).not.toBeNull();

  setInteractive(false);
  flush();

  expect(slot()).not.toBeNull();
  expect(
    document.querySelector('[data-testid="turns-confirmation"]')
  ).toBeNull();
  expect(document.querySelector('[data-testid="turns-hint"]')).toBeNull();

  setInteractive(true);
  flush();

  expect(slot()).not.toBeNull();
  expect(
    document.querySelector('[data-testid="turns-confirmation"]')
  ).not.toBeNull();
});

test('phone seated play keeps the confirmation slot mounted across turn switches', () => {
  const [interactive, setInteractive] = createSignal(true);
  renderBoard(
    () => (
      <BattleshipBoard
        position={MIDGAME}
        orientation="white"
        interactive={interactive()}
        sound={false}
        syncKey={0}
        setup={FLEET}
        hand={null}
        committed={[]}
        commitment={null}
        testId="phone-turns"
        onAction={() => undefined}
      />
    ),
    390
  );

  const slot = () =>
    document.querySelector('[data-component="BattleshipConfirmationSlot"]');
  expect(slot() !== null).toBe(true);
  expect(
    document.querySelector('[data-testid="phone-turns-hint"]') !== null
  ).toBe(true);

  setInteractive(false);
  flush();

  expect(slot() !== null).toBe(true);
  expect(
    document.querySelector('[data-testid="phone-turns-hint"]') === null
  ).toBe(true);

  setInteractive(true);
  flush();

  expect(slot() !== null).toBe(true);
  expect(
    document.querySelector('[data-testid="phone-turns-hint"]') !== null
  ).toBe(true);
});

test('seated play keeps the confirmation slot mounted when the game finishes', () => {
  const [position, setPosition] = createSignal(MIDGAME);
  const [interactive, setInteractive] = createSignal(true);
  renderBoard(
    () => (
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
        testId="finish"
        onAction={() => undefined}
      />
    ),
    1440
  );

  const slot = () =>
    document.querySelector('[data-component="BattleshipConfirmationSlot"]');
  expect(slot()).not.toBeNull();
  expect(
    document.querySelector('[data-testid="finish-confirmation"]')
  ).not.toBeNull();

  setPosition(encodeBattleshipPosition(WON_SHOTS));
  setInteractive(false);
  flush();

  expect(slot()).not.toBeNull();
  expect(
    document.querySelector('[data-testid="finish-confirmation"]')
  ).toBeNull();
});

test('a seated player whose setup has not arrived keeps the slot once they have had a turn', () => {
  const [interactive, setInteractive] = createSignal(true);
  renderBoard(
    () => (
      <BattleshipBoard
        position={MIDGAME}
        orientation="white"
        interactive={interactive()}
        sound={false}
        syncKey={0}
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        testId="arriving"
        onAction={() => undefined}
      />
    ),
    1440
  );
  const slot = () =>
    document.querySelector('[data-component="BattleshipConfirmationSlot"]');
  expect(slot()).not.toBeNull();

  setInteractive(false);
  flush();

  expect(slot()).not.toBeNull();
});

test('spectators do not reserve an empty confirmation slot', () => {
  renderBoard(
    () => (
      <BattleshipBoard
        position={MIDGAME}
        orientation="white"
        interactive={false}
        sound={false}
        syncKey={0}
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        testId="watch"
        onAction={() => undefined}
      />
    ),
    1440
  );
  expect(
    document.querySelector('[data-component="BattleshipConfirmationSlot"]')
  ).toBeNull();
});

test('the confirmation slot stays transparent while idle so the fleet roster remains visible', () => {
  const view = renderBoard(
    () => (
      <BattleshipBoard
        position={MIDGAME}
        orientation="white"
        interactive
        sound={false}
        syncKey={0}
        setup={FLEET}
        hand={null}
        committed={[]}
        commitment={null}
        testId="roster-clear"
        onAction={() => undefined}
      />
    ),
    414
  );

  const slots = () =>
    document.querySelectorAll('[data-component="BattleshipConfirmationSlot"]');
  const targetSlot = () => slots().item(1);
  expect(targetSlot()?.getAttribute('data-quiet')).toBe('true');

  fireEvent.click(byTestId('roster-clear-target-e5'));
  flush();
  expect(targetSlot()?.getAttribute('data-quiet')).toBeNull();

  view.clock.advance(LOCK_ON_MS);
  flush();
  expect(targetSlot()?.getAttribute('data-quiet')).toBeNull();
});

test('toggling density adds no visible guidance paragraph and stays steady across turn switches', () => {
  const [position, setPosition] = createSignal(MIDGAME);
  const [interactive, setInteractive] = createSignal(true);
  const view = renderBoard(
    () => (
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
        testId="density-steady"
        onAction={() => undefined}
      />
    ),
    414
  );

  fireEvent.click(view.getByRole('button', { name: 'Show likely spots' }));
  flush();
  expect(view.getByRole('button', { name: 'Hide likely spots' })).toBeTruthy();
  expect(
    document.querySelectorAll('[data-component="GameActions"] > p')
  ).toHaveLength(0);
  expect(
    byTestId('density-steady-target-e5').getAttribute('aria-label')
  ).toMatch(/likely ship spot/);

  setPosition(encodeBattleshipPosition(['f10:hit', 'a2:miss', 'e5:miss']));
  setInteractive(false);
  flush();
  expect(view.getByRole('button', { name: 'Hide likely spots' })).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Compare shots' })).toBeNull();
  expect(
    byTestId('density-steady-target-g5').getAttribute('aria-label')
  ).toMatch(/likely ship spot/);

  fireEvent.click(byTestId('density-steady-view-own'));
  fireEvent.click(view.getByRole('button', { name: 'Hide likely spots' }));
  fireEvent.click(view.getByRole('button', { name: 'Show likely spots' }));
  flush();
  expect(
    byTestId('density-steady-view-panels').getAttribute('data-selected')
  ).toBe('target');
});

test('density stays mounted and review stays hidden while a seated player’s shot is in flight', () => {
  const [interactive, setInteractive] = createSignal(true);
  const view = renderBoard(
    () => (
      <BattleshipBoard
        position={MIDGAME}
        orientation="white"
        interactive={interactive()}
        sound={false}
        syncKey={0}
        setup={FLEET}
        hand={null}
        committed={[]}
        commitment={null}
        testId="density-inflight"
        onAction={() => undefined}
      />
    ),
    390
  );

  expect(view.getByRole('button', { name: 'Show likely spots' })).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Compare shots' })).toBeNull();

  setInteractive(false);
  flush();
  expect(view.getByRole('button', { name: 'Show likely spots' })).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Compare shots' })).toBeNull();
});

test('finishing a phone game remounts PairedPanels fresh so wrapping review actions never shift the live board', () => {
  const [position, setPosition] = createSignal(MIDGAME);
  const [interactive, setInteractive] = createSignal(true);
  const view = renderBoard(
    () => (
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
        testId="finish-phone"
        onAction={() => undefined}
      />
    ),
    390
  );

  const panelsBefore = byTestId('finish-phone-view-panels');
  const boardBefore = document.querySelector(
    '[data-panel="target"] [data-component="BattleshipWholeBoard"]'
  );
  expect(view.getByRole('button', { name: 'Show likely spots' })).toBeTruthy();
  expect(boardBefore).not.toBeNull();

  setInteractive(false);
  flush();
  expect(byTestId('finish-phone-view-panels')).toBe(panelsBefore);

  setPosition(encodeBattleshipPosition(WON_SHOTS));
  flush();

  const panelsAfter = byTestId('finish-phone-view-panels');
  const boardAfter = document.querySelector(
    '[data-panel="target"] [data-component="BattleshipWholeBoard"]'
  );
  expect(panelsAfter).not.toBe(panelsBefore);
  expect(boardAfter).not.toBe(boardBefore);
  expect(view.queryByRole('button', { name: 'Show likely spots' })).toBeNull();
  expect(view.getByRole('button', { name: 'Replay shots' })).toBeTruthy();
  expect(view.queryByRole('button', { name: 'First shot' })).toBeNull();
  expect(view.getByRole('button', { name: 'Compare shots' })).toBeTruthy();
});
