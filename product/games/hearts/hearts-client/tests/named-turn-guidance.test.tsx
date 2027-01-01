import { afterEach, expect, test } from 'bun:test';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { TableParticipants } from '@product/game-ui-client/participants';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { heartsFrame } from '@product/hearts-client/hearts-frame';
import type { Card } from '@product/hearts-shared/hearts-cards';
import { encodeHearts } from '@product/hearts-shared/hearts-position';
import { cleanup } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, gameSideOf, renderBoard } from './render';

afterEach(cleanup);

const NAMES: Record<GameSide, string> = {
  white: 'Anika Rao',
  black: 'Luis Ortega',
  red: 'Mei Chen',
  blue: 'Zoë Martin',
};
const nameOf: GamePlayerName = (side) => NAMES[side];
const position = (plays: readonly Card[]) =>
  encodeHearts({
    deal: 4,
    phase: 'play',
    scores: [12, 30, 8, 28],
    lead: 0,
    plays: [...plays],
    last: null,
  });
const NORTH_TURN = position(['2C', '3C']);
const EAST_TRICK = position(['2C', '3C', '4C', '5C']);

// regression: hearts-named-opponent-watcher-guidance
test('opponent and watcher hear the resolved North player, while North hears Your turn', () => {
  for (const viewer of ['white', null] as const) {
    expect(heartsFrame.turnStatus(NORTH_TURN, viewer, [], nameOf)).toBe(
      'Mei Chen to play.'
    );
  }
  expect(heartsFrame.turnStatus(NORTH_TURN, 'red', [], nameOf)).toBe(
    'Your turn.'
  );
});

// regression: hearts-named-opponent-watcher-guidance
test('the completed trick names its actual taker for opponents and watchers', () => {
  for (const viewer of ['white', null] as const) {
    expect(heartsFrame.turnStatus(EAST_TRICK, viewer, [], nameOf)).toBe(
      'Zoë Martin took the trick with the five of clubs and leads.'
    );
  }
  expect(heartsFrame.turnStatus(EAST_TRICK, 'blue', [], nameOf)).toBe(
    'You took the trick with the five of clubs and lead.'
  );
});

// regression: hearts-named-opponent-watcher-guidance
test('unknown and whitespace identities retain a meaningful compass fallback', () => {
  for (const unknown of [null, '', '  ']) {
    expect(heartsFrame.turnStatus(NORTH_TURN, null, [], () => unknown)).toBe(
      'North to play.'
    );
    expect(heartsFrame.turnStatus(EAST_TRICK, null, [], () => unknown)).toBe(
      'East took the trick with the five of clubs and leads.'
    );
  }
});

// regression: hearts-named-opponent-watcher-guidance
test('the board reads reactive semantic identity rather than the lent JSX', () => {
  const [name, setName] = createSignal<string | null>('Mei Chen');
  renderBoard(() => (
    <TableParticipants
      seat={(side) => ({
        get name() {
          return side === 'red' ? name() : NAMES[gameSideOf(side)];
        },
        content: <>Opaque player content</>,
      })}
    >
      <HeartsBoard
        seats={[{ side: 'red', name: 'Unlisted identity' }]}
        position={NORTH_TURN}
        orientation="white"
        interactive={false}
        sound={false}
        syncKey={0}
        setup={null}
        hand={null}
        commitment={null}
        committed={[]}
        testId="named-hearts"
        onAction={() => undefined}
      />
    </TableParticipants>
  ));
  expect(byTestId('named-hearts-center').textContent).toBe('Mei Chen to play.');
  setName('Mei Chen updated');
  flush();
  expect(byTestId('named-hearts-center').textContent).toBe(
    'Mei Chen updated to play.'
  );
  setName(null);
  flush();
  expect(byTestId('named-hearts-center').textContent).toBe('North to play.');
  expect(byTestId('named-hearts-seat-red').textContent).toContain(
    'Opaque player content'
  );
  expect(document.body.textContent).not.toContain('Unlisted identity');
});

test('a spectator follows the listed players around the table, even as names resolve and seats rotate', () => {
  const [orientation, turn] = createSignal<GameSide>('blue');
  const [name, setName] = createSignal<string | undefined>('  ');
  renderBoard(() => (
    <HeartsBoard
      position={NORTH_TURN}
      orientation={orientation()}
      seats={[
        { side: 'white', name: 'avery_and_friends_1' },
        { side: 'black', name: 'avery_and_friends_2' },
        { side: 'red', name: name() },
      ]}
      interactive={false}
      sound={false}
      syncKey={0}
      setup={null}
      hand={null}
      commitment={null}
      committed={[]}
      testId="spectator"
      onAction={() => undefined}
    />
  ));
  const red = () => byTestId('spectator-seat-red');
  expect(red()).toHaveAttribute('data-position', 'right');
  expect(red()).toHaveAttribute('aria-label', 'North');
  expect(byTestId('spectator-seat-blue')).toHaveAttribute('aria-label', 'East');
  expect(byTestId('spectator-seat-white')).toHaveAttribute(
    'aria-label',
    'South · avery_and_friends_1'
  );
  expect(byTestId('spectator-seat-black')).toHaveAttribute(
    'aria-label',
    'West · avery_and_friends_2'
  );
  setName('  Mei Chen  ');
  turn('red');
  flush();
  expect(red()).toHaveAttribute('data-position', 'bottom');
  expect(red()).toHaveAttribute('aria-label', 'Mei Chen');
  expect(byTestId('spectator-center').textContent).toBe('Mei Chen to play.');
  expect(document.body.textContent).not.toContain('(you)');
  setName(undefined);
  flush();
  expect(red()).toHaveAttribute('aria-label', 'North');
  expect(document.body.textContent).not.toContain('Mei Chen');
});
