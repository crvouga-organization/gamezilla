import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { routeTrial } from '../src/quoridor-trials';

const board = join(
  dirname(
    Bun.resolveSync('@product/quoridor-board-client/position', import.meta.dir)
  ),
  'board.css'
);

test('a height-fitted board is not capped narrower than the width its padding assumes', async () => {
  const css = await Bun.file(board).text();
  const rule =
    /& \[data-board-theme="quoridor"\]\[data-fill\] \{\s*--grid-width:[^;]*;([^}]*)\}/.exec(
      css
    );
  expect(rule?.[1]).toMatch(/max-width:\s*none;/);
  expect(rule?.[1]).toMatch(/padding-inline:/);
});

test('comparing either route keeps the pawn, legal moves and lesson actions available', async () => {
  const step = routeTrial('classic', 'race');
  const position = present(step.play(step.initial(), 'e2', 0), 'first round');
  const { clock, timers } = createHarnessClock();
  const actions: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <step.Board
          position={position}
          moveCount={1}
          syncKey={0}
          complete={false}
          readOnly={false}
          showGuide
          onAction={(action) => actions.push(action)}
          onGuide={() => {}}
          onLeave={() => {}}
        />
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(await view.findByTestId('compare-routes'));
  for (const route of ['route-1', 'route-0']) {
    fireEvent.click(view.getByTestId(route));
    flush();
    expect(view.getByTestId(route)).toHaveAttribute('aria-pressed', 'true');
    for (const control of [
      'action-e2',
      'action-e3',
      'turn-move',
      'turn-wall',
    ]) {
      expect(view.getByTestId('practice-board-' + control)).toBeDefined();
    }
    expect(view.getByTestId('trial-example')).toBeEnabled();
    expect(view.getByTestId('undo-round')).toBeEnabled();
  }
  fireEvent.click(view.getByTestId('practice-board-action-e3'));
  expect(actions).toEqual(['e3']);
  view.unmount();
});
