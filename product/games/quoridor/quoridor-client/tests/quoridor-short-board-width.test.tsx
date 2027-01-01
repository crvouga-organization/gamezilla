import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { routeTrial } from '../src/quoridor-trials';

const styles = dirname(
  Bun.resolveSync('@product/quoridor-board-client/position', import.meta.dir)
);
const board = join(styles, 'board.css');
const lessons = join(styles, 'board-lessons.css');

test('a height-fitted board is not capped narrower than the width its padding assumes', async () => {
  const css = await Bun.file(board).text();
  const rule =
    /& \[data-board-theme="quoridor"\]\[data-fill\] \{\s*--grid-width:[^;]*;([^}]*)\}/.exec(
      css
    );
  expect(rule?.[1]).toMatch(/max-width:\s*none;/);
  expect(rule?.[1]).toMatch(/padding-inline:/);
});

function mountTrial(
  step: ReturnType<typeof routeTrial>,
  position: string,
  moveCount: number,
  showGuide: boolean,
  session?: { readonly syncKey?: number; readonly readOnly?: boolean }
) {
  const { clock, timers } = createHarnessClock();
  const actions: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <step.Board
          position={position}
          moveCount={moveCount}
          syncKey={session?.syncKey ?? 0}
          complete={false}
          readOnly={session?.readOnly ?? false}
          showGuide={showGuide}
          onAction={(action) => actions.push(action)}
          onGuide={() => {}}
          onLeave={() => {}}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return { view, actions };
}

test('the example gives each keyboard boundary a live next action', async () => {
  const step = routeTrial('hill', 'detour');
  const { view, actions } = mountTrial(step, step.initial(), 0, true);
  const activate = (id: string) => {
    const button = view.getByTestId('trial-' + id);
    button.focus();
    fireEvent.click(button);
    flush();
  };
  try {
    await view.findByTestId('trial-example');
    activate('example');
    expect(view.getByTestId('trial-next')).toHaveFocus();
    activate('next');
    expect(view.getByTestId('trial-next')).toBeDisabled();
    expect(view.getByTestId('trial-return')).toHaveFocus();
    activate('previous');
    expect(view.getByTestId('trial-previous')).toBeDisabled();
    expect(view.getByTestId('trial-next')).toHaveFocus();
    activate('return');
    expect(view.getByTestId('trial-example')).toHaveFocus();
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('returning from an example restores the wall history and still requires placement', async () => {
  const step = routeTrial('hill', 'detour');
  const { view, actions } = mountTrial(step, step.initial(), 0, true);
  const click = (id: string) => fireEvent.click(view.getByTestId(id));
  const board = (id: string) => click('practice-board-' + id);
  try {
    await view.findByTestId('trial-example');
    board('coordinates');
    board('mode-h');
    board('action-a2h');
    board('action-e5h');
    click('compare-routes');
    click('route-2');
    click('trial-example');
    click('trial-next');
    expect(view.getByTestId('route-2')).toHaveTextContent('6');
    expect(view.queryByTestId('practice-board-wall-commit')).toBeNull();
    expect(view.queryByTestId('practice-board-wall-undo')).toBeNull();
    click('trial-return');
    expect(view.getByTestId('compare-routes')).toHaveTextContent('2→6');
    board('wall-undo');
    expect(view.getByTestId('practice-board-action-a2h')).toHaveAttribute(
      'data-preview-edge-top',
      'true'
    );
    board('action-e5h');
    fireEvent.click(view.getByRole('button', { name: 'Done' }));
    click('trial-example');
    click('trial-return');
    expect(view.getByTestId('route-2')).toHaveTextContent('2→6');
    expect(actions).toEqual([]);
    board('wall-commit');
    expect(actions).toEqual(['e5h']);
  } finally {
    view.unmount();
  }
});

for (const reset of ['restart', 'read-only'] as const) {
  test(
    'a ' + reset + ' transition during an example clears the wall',
    async () => {
      const step = routeTrial('hill', 'detour');
      const [epoch, change] = createSignal(0);
      const { view, actions } = mountTrial(step, step.initial(), 0, true, {
        get syncKey() {
          return reset === 'restart' ? epoch() : 0;
        },
        get readOnly() {
          return reset === 'read-only' && epoch() === 1;
        },
      });
      const click = (id: string) => fireEvent.click(view.getByTestId(id));
      try {
        await view.findByTestId('trial-example');
        click('practice-board-coordinates');
        click('practice-board-mode-h');
        click('practice-board-action-e5h');
        fireEvent.click(view.getByRole('button', { name: 'Done' }));
        expect(view.getByTestId('practice-board-wall-commit')).toBeEnabled();
        click('trial-example');
        change(1);
        flush();
        expect(view.queryByTestId('trial-return')).toBeNull();
        change(2);
        flush();
        expect(view.getByTestId('trial-example')).toBeEnabled();
        expect(view.queryByTestId('practice-board-wall-commit')).toBeNull();
        expect(actions).toEqual([]);
      } finally {
        view.unmount();
      }
    }
  );
}

test('a coordinate wall keeps the selected lesson route and waits for explicit placement after Done', async () => {
  const step = routeTrial('hill', 'detour');
  const { view, actions } = mountTrial(step, step.initial(), 0, false);
  const control = (id: string) => view.getByTestId('practice-board-' + id);
  const press = (id: string) => fireEvent.click(control(id));
  try {
    fireEvent.click(await view.findByTestId('compare-routes'));
    fireEvent.click(view.getByTestId('route-2'));
    press('coordinates');
    expect(view.queryByTestId('route-details')).toBeNull();
    expect(view.queryByTestId('route-chart')).toBeNull();
    press('mode-h');
    press('action-e5h');
    const compare = view.getByTestId('compare-routes');
    expect(compare).toHaveAccessibleName(
      'Compare routes. North green triangle distance 2 now, 6 with this wall'
    );
    fireEvent.click(compare);
    expect(view.getByTestId('route-2')).toHaveAttribute('aria-pressed', 'true');
    expect(
      view.getByRole('dialog', { name: 'Compare routes' })
    ).toContainElement(view.getByTestId('route-chart'));
    fireEvent.click(view.getByTestId('show-route'));
    fireEvent.click(view.getByRole('button', { name: 'Done' }));
    expect(control('wall-rotate')).toHaveFocus();
    expect(control('action-e5h')).toHaveAttribute(
      'data-preview-edge-top',
      'true'
    );
    const north = view.getByTestId('route-2');
    expect(north).toHaveAttribute('aria-pressed', 'true');
    expect(north).toHaveTextContent('2→6');
    expect(actions).toEqual([]);
    press('wall-commit');
    expect(actions).toEqual(['e5h']);
  } finally {
    view.unmount();
  }
});

test('comparing either route keeps the pawn, legal moves and lesson actions available', async () => {
  const step = routeTrial('classic', 'race');
  const position = present(step.play(step.initial(), 'e2', 0), 'first round');
  const { view, actions } = mountTrial(step, position, 1, true);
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
  const history = () =>
    view.getByTestId('route-chart').getAttribute('aria-label');
  const previous = history();
  fireEvent.click(view.getByTestId('route-details'));
  const dialog = view.getByRole('dialog', { name: 'Route details' });
  expect(dialog).toContainElement(view.getByTestId('route-chart'));
  expect(history()).toBe(previous);
  fireEvent.click(view.getByTestId('close-route-details'));
  expect(view.queryByRole('dialog')).toBeNull();
  expect(history()).toBe(previous);
  expect(view.getByTestId('route-0')).toHaveAttribute('aria-pressed', 'true');
  expect(actions).toEqual([]);
  fireEvent.click(view.getByTestId('practice-board-action-e3'));
  expect(actions).toEqual(['e3']);
  view.unmount();
});

test('coordinate entry keeps the clue, worked example and undo available inside the route sheet', async () => {
  const step = routeTrial('classic', 'race');
  const position = present(step.play(step.initial(), 'e2', 0), 'first round');
  const { view, actions } = mountTrial(step, position, 1, true);
  const tap = (id: string) => fireEvent.click(view.getByTestId(id));
  try {
    await view.findByTestId('trial-example');
    tap('practice-board-coordinates');
    expect(view.queryByTestId('trial-example')).toBeNull();
    expect(view.queryByTestId('undo-round')).toBeNull();
    tap('compare-routes');
    const dialog = view.getByRole('dialog', { name: 'Compare routes' });
    expect(dialog).toContainElement(view.getByTestId('trial-example'));
    expect(dialog).toContainElement(view.getByTestId('undo-round'));
    tap('trial-example');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.getByTestId('trial-next')).toBeEnabled();
    expect(view.getByTestId('trial-next')).toHaveFocus();
    tap('trial-return');
    expect(view.getByTestId('practice-board-precise-target')).toBeEnabled();
    expect(view.getByTestId('compare-routes')).toHaveFocus();
    tap('compare-routes');
    tap('show-route');
    expect(view.queryByRole('dialog')).toBeNull();
    fireEvent.click(view.getByRole('button', { name: 'Done' }));
    expect(view.getByTestId('trial-example')).toBeEnabled();
    expect(view.getByTestId('undo-round')).toBeEnabled();
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});

// regression: quoridor-example-moves-the-board
test('the worked example keeps the board where the trial has it', async () => {
  const css = (await Bun.file(lessons).text()).replaceAll(/\s+/g, ' ');
  expect(css).toContain(
    '[data-quoridor-mode]:has(> [data-quoridor-turn]):has( > [data-quoridor-routes] > p )'
  );
  const step = routeTrial('classic', 'race');
  const { clock, timers } = createHarnessClock();
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        <step.Board
          position={step.initial()}
          moveCount={0}
          syncKey={0}
          complete={false}
          readOnly={false}
          showGuide
          onAction={() => {}}
          onGuide={() => {}}
          onLeave={() => {}}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const besideTheBoard = (part: string) =>
    view.container.querySelectorAll('[data-quoridor-mode] > ' + part).length;
  for (const control of ['trial-example', 'trial-next', 'trial-return']) {
    expect(besideTheBoard('[data-quoridor-turn]')).toBe(1);
    expect(besideTheBoard('[data-quoridor-routes] > p')).toBe(1);
    fireEvent.click(await view.findByTestId(control));
    flush();
  }
  view.unmount();
});
