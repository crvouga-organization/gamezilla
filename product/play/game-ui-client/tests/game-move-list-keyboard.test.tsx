import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { MoveRecord } from '../src/game-command/index';
import { GameMoveList } from '../src/game-move-list/index';
import { ReviewMoves } from '../src/game-move-steps/index';

afterEach(cleanup);

function move(ply: number) {
  return { ply, label: String(ply), accessibleName: 'Move ' + String(ply) };
}

function moves(first: number, count: number) {
  return Array.from({ length: count }, (_, index) => move(first + index));
}

const button = (ply: number) =>
  screen.getByRole<HTMLButtonElement>('button', {
    name: 'Move ' + String(ply),
  });

function stops(name = 'Moves played') {
  const list = screen.getByRole('list', { name });
  return [...list.querySelectorAll('button')].filter(
    (move) => move.tabIndex === 0 && !move.disabled
  );
}

function key(
  target: HTMLElement,
  key: string,
  options: KeyboardEventInit = {}
) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
  target.dispatchEvent(event);
  flush();
  return event.defaultPrevented;
}

test('the analysis line has one tab stop and keeps the full notation and seat while browsing', () => {
  const [shown, seek] = createSignal(129);
  const record = moves(1, 129).map((entry) => ({
    ...entry,
    label: 'Pop 7',
    accessibleName: `Line move ${entry.ply} · Pop 7, Red`,
  }));
  renderWithI18n(() => (
    <ThemeProvider>
      <MoveRecord
        source="analysis"
        current={shown()}
        moves={record}
        onSelect={seek}
      />
    </ThemeProvider>
  ));
  const control = (ply: number) =>
    screen.getByRole<HTMLButtonElement>('button', {
      name: `Line move ${ply} · Pop 7, Red`,
    });
  const line = screen.getByRole('toolbar', { name: 'Moves in this line' });
  expect(line).toHaveAttribute('data-record', 'analysis');
  expect(stops('Moves in this line')).toEqual([control(129)]);
  control(129).focus();
  expect(key(control(129), 'Home')).toBe(true);
  expect(control(1)).toHaveFocus();
  expect(key(control(1), 'ArrowDown')).toBe(true);
  expect(control(2)).toHaveFocus();
  expect(stops('Moves in this line')).toEqual([control(2)]);
  expect(untrack(shown)).toBe(129);
  fireEvent.click(control(2));
  flush();
  expect(control(2)).toHaveAttribute('aria-current', 'step');
  expect(untrack(shown)).toBe(2);
  expect(key(control(2), 'End')).toBe(true);
  expect(control(129)).toHaveFocus();
  expect(untrack(shown)).toBe(2);
});

test('a 20-move replay has one stop for all moves and browsing leaves the board alone', () => {
  const [shown, seek] = createSignal(10);
  const record = moves(1, 20);
  renderWithI18n(() => (
    <ThemeProvider>
      <MoveRecord
        source="replay"
        current={shown()}
        moves={record}
        onSelect={seek}
      />
      <ReviewMoves source="replay" ply={shown()} total={20} onSeek={seek} />
    </ThemeProvider>
  ));
  expect(stops()).toHaveLength(1);
  expect(stops()[0]).toBe(button(10));
  const toolbar = screen.getByRole('toolbar', { name: 'Moves played' });
  expect(toolbar).not.toHaveAttribute('data-record');
  expect(toolbar).toHaveAttribute('tabindex', '-1');
  expect(screen.getByRole('list', { name: 'Moves played' })).toHaveAttribute(
    'tabindex',
    '-1'
  );
  expect(toolbar).toContainElement(button(10));
  button(10).focus();
  expect(key(button(10), 'ArrowLeft')).toBe(true);
  expect(button(9)).toHaveFocus();
  expect(stops()).toEqual([button(9)]);
  expect(untrack(shown)).toBe(10);
  expect(button(10)).toHaveAttribute('aria-current', 'step');
  expect(key(button(9), 'Home')).toBe(true);
  expect(button(1)).toHaveFocus();
  expect(key(button(1), 'End')).toBe(true);
  expect(button(20)).toHaveFocus();
  expect(untrack(shown)).toBe(10);
  expect(key(button(20), ' ')).toBe(false);
  fireEvent.click(button(20));
  flush();
  expect(button(20)).toHaveFocus();
  expect(button(20)).toHaveAttribute('aria-current', 'step');
  expect(untrack(shown)).toBe(20);
});

test('Tab exits from either direction and returns to the displayed move after a live update', () => {
  const [record, setRecord] = createSignal(moves(81, 40));
  const [shown, seek] = createSignal(118);
  const live: number[] = [];
  renderWithI18n(() => (
    <ThemeProvider>
      <MoveRecord
        source="session"
        current={shown()}
        moves={record()}
        onSelect={seek}
      />
      <ReviewMoves
        source="live"
        following={false}
        ply={shown()}
        total={121}
        onSeek={seek}
        returnLive={() => live.push(121)}
      />
    </ThemeProvider>
  ));
  button(118).focus();
  key(button(118), 'Home');
  expect(button(81)).toHaveFocus();
  expect(key(button(81), 'ArrowUp')).toBe(true);
  expect(button(81)).toHaveFocus();
  key(button(81), 'ArrowDown');
  expect(button(82)).toHaveFocus();
  setRecord(moves(82, 40));
  flush();
  expect(button(82)).toHaveFocus();
  key(button(82), 'End');
  expect(button(121)).toHaveFocus();
  expect(live).toEqual([]);
  expect(key(button(121), 'ArrowRight')).toBe(true);
  expect(key(button(121), 'Tab')).toBe(false);
  expect(key(button(121), 'Tab', { shiftKey: true })).toBe(false);
  const back = screen.getByTestId('game-session-review-back');
  back.focus();
  flush();
  expect(stops()).toEqual([button(118)]);
  expect(key(back, 'End')).toBe(true);
  expect(live).toEqual([121]);
});

test('Home, End and adjacent moves cross virtual pages without seeking or formatting the whole record', () => {
  let reads = 0;
  const record = {
    length: 5000,
    at(index: number) {
      reads++;
      return move(index + 1);
    },
  };
  renderWithI18n(() => (
    <ThemeProvider>
      <MoveRecord
        source="replay"
        current={0}
        moves={record}
        onSelect={() => {
          throw new Error('Browsing must not seek');
        }}
      />
      <button type="button">After</button>
    </ThemeProvider>
  ));
  expect(stops()).toEqual([button(1)]);
  expect(button(1)).not.toHaveAttribute('aria-current');
  button(80).focus();
  flush();
  expect(stops()).toEqual([button(80)]);
  key(button(80), 'ArrowRight');
  expect(button(81)).toHaveFocus();
  key(button(81), 'End');
  expect(button(5000)).toHaveFocus();
  expect(screen.queryByRole('button', { name: 'Move 1' })).toBeNull();
  key(button(5000), 'Home');
  expect(button(1)).toHaveFocus();
  key(button(1), 'End');
  screen.getByRole('button', { name: 'After' }).focus();
  flush();
  expect(stops()).toEqual([button(1)]);
  expect(reads).toBeLessThan(600);
});

test('an empty, locked or inert move does not take a turn in keyboard navigation', () => {
  const [record, setRecord] = createSignal(moves(1, 0));
  const [locked, setLocked] = createSignal(false);
  renderWithI18n(() => (
    <GameMoveList
      layout="turn"
      aria-label="Moves played"
      current={record().length}
      perTurn={3}
      wrap
      locked={locked()}
      moves={record()}
      onSelect={() => undefined}
    />
  ));
  expect(stops()).toEqual([]);
  setRecord(moves(1, 2));
  flush();
  expect(stops()).toEqual([button(2)]);
  button(2).focus();
  expect(key(button(2), 'End')).toBe(true);
  expect(button(2)).toHaveFocus();
  setLocked(true);
  flush();
  expect(stops()).toEqual([]);
  expect(screen.queryByRole('toolbar')).toBeNull();
  expect(button(2)).toBeDisabled();
  expect(key(button(2), 'ArrowLeft')).toBe(false);
});

test('when a compact strip reuses its buttons for another turn, focus and its one tab stop stay together', () => {
  const [shown, seek] = createSignal(1);
  const record = moves(1, 4);
  renderWithI18n(() => (
    <GameMoveList
      layout="turn"
      aria-label="Moves played"
      current={shown()}
      perTurn={2}
      moves={record}
      onSelect={seek}
    />
  ));
  button(1).focus();
  seek(4);
  flush();
  expect(stops()).toEqual([button(4)]);
  expect(button(4)).toHaveFocus();
  key(button(4), 'Home');
  expect(button(3)).toHaveFocus();
  expect(untrack(shown)).toBe(4);
});

test('modified, composing and already handled keys stay with their owner', () => {
  renderWithI18n(() => (
    <MoveRecord
      source="match"
      current={2}
      moves={moves(1, 3)}
      onSelect={() => undefined}
    />
  ));
  const current = button(2);
  current.focus();
  for (const modifier of [
    { altKey: true },
    { ctrlKey: true },
    { metaKey: true },
    { shiftKey: true },
    { isComposing: true },
  ]) {
    expect(key(current, 'ArrowRight', modifier)).toBe(false);
  }
  current.addEventListener('keydown', (event) => event.preventDefault(), {
    capture: true,
    once: true,
  });
  key(current, 'ArrowLeft');
  expect(current).toHaveFocus();
  expect(key(current, 'Enter')).toBe(false);
  expect(key(current, 'PageDown')).toBe(false);
});
