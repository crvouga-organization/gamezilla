import { expect, test } from 'bun:test';
import {
  BattleshipBoard,
  LOCK_ON_MS,
  TURN_TRANSITION_MS,
} from '@libs/battleship-client-ts/battleship-board';
import { battleshipFrame } from '@libs/battleship-client-ts/battleship-frame';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import {
  battleshipRules,
  resolveBattleshipShot,
} from '@libs/battleship-shared-ts/battleship-rules';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

const FLEETS = {
  white:
    'fleet:carrier@c3h;battleship@a5h;cruiser@a7h;submarine@a9h;destroyer@j1v',
  black:
    'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h',
};

function requireValue<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) throw new Error(label);
  return value;
}

function mountDropsBoard(opening: string) {
  const [position, setPosition] = createSignal(opening);
  const [interactive, setInteractive] = createSignal(true);
  const actions: string[] = [];
  const playMove = (proposal: string, random: () => number) => {
    const resolved = requireValue(
      resolveBattleshipShot(position(), proposal, FLEETS, { random }),
      'resolved'
    );
    const played = requireValue(
      battleshipRules.play(position(), resolved, '', []),
      'played'
    );
    setPosition(played.position);
    setInteractive(played.turn === 'white');
  };
  const view = renderBoard(() => (
    <BattleshipBoard
      position={position()}
      orientation="white"
      interactive={interactive()}
      sound={false}
      syncKey={0}
      setup={FLEETS.white}
      hand={null}
      committed={[]}
      commitment={null}
      testId="board"
      onAction={(proposal) => {
        actions.push(proposal);
        playMove(proposal, () => 0.5);
      }}
    />
  ));
  return { actions, position, playMove, clock: view.clock };
}

test('Power-ups option configures Drops mode cleanly', () => {
  const rounds = battleshipFrame.options.find((group) => group.id === 'rounds');
  if (rounds?.kind !== 'choice') throw new Error('missing rounds option');
  expect(rounds.options.map((choice) => choice.value)).toEqual([
    'powers-off',
    'powers-on',
    'powers-drops',
  ]);
  const dropsPos = requireValue(
    battleshipRules.configuration?.apply(
      battleshipRules.initial(),
      rounds.encode('powers-drops')
    ),
    'drops position'
  );
  expect(rounds.read(dropsPos)).toBe('powers-drops');
});

test('a ? power-up drop appears on both boards and shooting it earns an interactive power-up', () => {
  const opening = encodeBattleshipPosition(
    ['drops/single/a1:miss?c3', 'drops/single/a2:miss?f4'],
    'drops'
  );
  const game = mountDropsBoard(opening);

  const targetDrop = byTestId('board-target-f4');
  expect(targetDrop.textContent).toBe('?');
  expect(targetDrop.getAttribute('data-power-drop')).toBe('true');
  expect(targetDrop.getAttribute('aria-label')).toBe(
    'Fire at F4, power-up drop'
  );

  const ownDrop = byTestId('board-own-c3');
  expect(ownDrop.textContent).toBe('?');
  expect(ownDrop.getAttribute('data-power-drop')).toBe('true');
  expect(ownDrop.getAttribute('aria-label')).toBe(
    'C3: your Carrier, power-up drop'
  );

  expect(document.querySelector('[data-testid^="board-power-"]')).toBeNull();
  expect(byTestId('board-drop-hint').textContent).toContain('Shoot ? at F4');

  fireEvent.click(targetDrop);
  game.clock.advance(LOCK_ON_MS);
  flush();
  expect(game.actions).toEqual(['f4']);
  expect(
    byTestId('board-target-f4').getAttribute('data-power-drop')
  ).toBeNull();
  expect(
    battleshipFrame.turnStatus(game.position(), 'white', [], () => null)
  ).toContain('Collected Pulse!');

  game.clock.advance(TURN_TRANSITION_MS);
  flush();
  game.playMove('j10', () => 0.9);
  flush();
  game.clock.advance(TURN_TRANSITION_MS);
  flush();
  const pulseButton = byTestId('board-power-pulse');
  expect(pulseButton.textContent).toBe('Pulse');
  fireEvent.click(pulseButton);
  fireEvent.click(byTestId('board-target-g4'));
  game.clock.advance(LOCK_ON_MS);
  flush();
  expect(game.actions).toEqual(['f4', 'pulse/g4']);
});
