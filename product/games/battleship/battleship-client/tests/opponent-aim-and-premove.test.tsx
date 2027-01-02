import { afterEach, expect, test } from 'bun:test';
import {
  BattleshipBoard,
  LOCK_ON_MS,
  TURN_TRANSITION_MS,
} from '@product/battleship-client/battleship-board';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

afterEach(cleanup);

const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

test('premoved target keeps its premove mark across view switches and turn handoff', () => {
  const [position, setPosition] = createSignal(
    encodeBattleshipPosition(['a1:miss'])
  );
  const [interactive, setInteractive] = createSignal(false);
  const actions: string[] = [];
  const view = renderBoard(() => (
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
      testId="premove"
      onAction={(action) => actions.push(action)}
    />
  ));

  fireEvent.click(byTestId('premove-view-target'));
  flush();
  fireEvent.click(byTestId('premove-target-d5'));
  flush();

  expect(byTestId('premove-target-d5').getAttribute('data-premove')).toBe(
    'true'
  );

  // Switching to watch your own fleet keeps the premove intact.
  fireEvent.click(byTestId('premove-view-own'));
  flush();
  expect(byTestId('premove-target-d5').getAttribute('data-premove')).toBe(
    'true'
  );

  // When the opponent shoots, the premove stays visible during the brief
  // focus handoff and then locks on and fires.
  setPosition(encodeBattleshipPosition(['a1:miss', 'b2:miss']));
  setInteractive(true);
  flush();
  expect(byTestId('premove-target-d5').getAttribute('data-premove')).toBe(
    'true'
  );

  view.clock.advance(TURN_TRANSITION_MS);
  flush();
  expect(byTestId('premove-lock-on').textContent).toContain('Locking on D5');
  view.clock.advance(LOCK_ON_MS);
  flush();
  expect(actions).toEqual(['d5']);
});

test('live opponent aim highlights the considered square on your fleet and clears on your turn', () => {
  const [position, setPosition] = createSignal(
    encodeBattleshipPosition(['a1:miss'])
  );
  const [interactive, setInteractive] = createSignal(false);
  const [opponentAim, setOpponentAim] = createSignal<string | null>('e5');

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
      opponentAim={opponentAim()}
      testId="live-aim"
      onAction={() => undefined}
    />
  ));

  expect(byTestId('live-aim-own-e5').getAttribute('data-opponent-aim')).toBe(
    'true'
  );

  setOpponentAim('f6');
  flush();
  expect(byTestId('live-aim-own-e5').getAttribute('data-opponent-aim')).toBe(
    null
  );
  expect(byTestId('live-aim-own-f6').getAttribute('data-opponent-aim')).toBe(
    'true'
  );

  // Once the opponent fires and it becomes our turn, the reticle clears.
  setPosition(encodeBattleshipPosition(['a1:miss', 'f6:miss']));
  setInteractive(true);
  flush();
  expect(byTestId('live-aim-own-f6').getAttribute('data-opponent-aim')).toBe(
    null
  );
});

test('bot opponent visually scans plausible squares on your fleet while thinking', () => {
  const [position, setPosition] = createSignal(
    encodeBattleshipPosition(['a1:miss'])
  );
  const [interactive, setInteractive] = createSignal(false);

  const view = renderBoard(() => (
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
      seats={[
        { side: 'white', name: 'Alice' },
        { side: 'black', name: 'Bot (medium)', bot: 'medium' },
      ]}
      testId="bot-aim"
      onAction={() => undefined}
    />
  ));

  const aimedCells = () =>
    [
      ...byTestId('bot-aim-own-grid').querySelectorAll(
        '[data-opponent-aim="true"]'
      ),
    ].map((el) => el.getAttribute('data-cell'));

  expect(aimedCells()).toEqual([]);

  view.clock.advance(450);
  flush();
  const first = aimedCells();
  expect(first).toHaveLength(1);

  view.clock.advance(800);
  flush();
  const second = aimedCells();
  expect(second).toHaveLength(1);
  expect(second[0]).not.toBe(first[0]);

  // Clears immediately when the bot fires.
  setPosition(encodeBattleshipPosition(['a1:miss', 'c4:miss']));
  setInteractive(true);
  flush();
  expect(aimedCells()).toEqual([]);
});

test('hovering a target square on your turn reports aim preview for live sharing', () => {
  const previews: (string | null)[] = [];
  renderBoard(() => (
    <BattleshipBoard
      position={encodeBattleshipPosition([])}
      orientation="white"
      interactive
      sound={false}
      syncKey={0}
      setup={FLEET}
      hand={null}
      committed={[]}
      commitment={null}
      testId="share-aim"
      onAction={() => undefined}
      onAimPreview={(cell) => previews.push(cell)}
    />
  ));

  fireEvent.pointerEnter(byTestId('share-aim-target-g7'));
  fireEvent.pointerLeave(byTestId('share-aim-target-g7'));
  expect(previews).toEqual(['g7', null]);
});
