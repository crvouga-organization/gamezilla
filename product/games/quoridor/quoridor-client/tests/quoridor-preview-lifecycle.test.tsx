import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { createQuoridorBoard } from '@product/quoridor-client/quoridor-board';
import {
  encodeQuoridor,
  playQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';

import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function mountBoard(mode: 'classic' | 'hill', moves: readonly string[] = []) {
  const { clock, timers } = createHarnessClock();
  const [game, setGame] = createSignal(replayQuoridor(mode, moves));
  const [syncKey, setSyncKey] = createSignal(0);
  const [viewer, setViewer] = createSignal<'white' | 'black'>();
  const [news, setNews] = createSignal(0);
  const actions: string[] = [];
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext>
        {createQuoridorBoard({
          get position() {
            news();
            return encodeQuoridor(game());
          },
          get syncKey() {
            return syncKey();
          },
          get viewer() {
            return viewer();
          },
          orientation: 'white',
          interactive: true,
          sound: false,
          setup: null,
          hand: null,
          committed: [],
          commitment: null,
          testId: 'lifecycle',
          onAction: (action) => actions.push(action),
        }).Board()}
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(view.getByTestId('lifecycle-coordinates'));
  const anchor = () => view.getByTestId('lifecycle-action-d4h');
  fireEvent.click(view.getByTestId('lifecycle-mode-h'));
  fireEvent.focus(anchor());
  fireEvent.click(anchor());
  return {
    view,
    anchor,
    actions,
    setSyncKey,
    setViewer,
    hearNews: () => {
      setNews((n) => n + 1);
      flush();
    },
    advance: () =>
      setGame(
        present(playQuoridor(game(), 'e2'), "playQuoridor(game(), 'e2')")
      ),
  };
}

// regression: quoridor-escape-preview-cancel
test('Escape on a selected wall anchor cancels without spending a wall in both variants', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view, anchor, actions } = mountBoard(mode);
    fireEvent.keyDown(anchor(), { key: 'Escape' });
    expect(view.queryByTestId('lifecycle-wall-commit')).toBeNull();
    expect(anchor().getAttribute('data-preview-edge-top')).toBe('false');
    expect(actions).toEqual([]);
    view.unmount();
  }
});

test('a different player cannot inherit a wall plan on an unchanged board', () => {
  const { view, anchor, actions, setViewer } = mountBoard('classic');
  try {
    setViewer('white');
    flush();
    fireEvent.click(anchor());
    fireEvent.click(view.getByTestId('lifecycle-action-d5h'));
    expect(view.getByTestId('lifecycle-wall-undo')).toBeEnabled();
    setViewer('black');
    flush();
    expect(view.queryByTestId('lifecycle-wall-commit')).toBeNull();
    expect(view.queryByTestId('lifecycle-wall-undo')).toBeNull();
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});

// regression: quoridor-stale-preview-on-position-change
test('an incoming move clears both the selected and focused wall preview', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view, advance } = mountBoard(mode);
    advance();
    flush();
    expect(view.queryByTestId('lifecycle-wall-commit')).toBeNull();
    expect(
      view
        .getByTestId('lifecycle-action-d4')
        .getAttribute('data-preview-edge-top')
    ).toBe('false');
    expect(view.getByTestId('lifecycle-wall-status').textContent).not.toContain(
      'Preview only'
    );
    view.unmount();
  }
});

// regression: quoridor-stale-preview-on-reset
test('a host reset clears the proposed wall even when the position is unchanged', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view, anchor, setSyncKey } = mountBoard(mode);
    setSyncKey(1);
    flush();
    expect(view.queryByTestId('lifecycle-wall-commit')).toBeNull();
    expect(anchor().getAttribute('data-preview-edge-top')).toBe('false');
    view.unmount();
  }
});

// regression: any-news-cleared-the-planned-walls
test('news that changes nothing on the board keeps the planned walls and the way back', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view, anchor, hearNews } = mountBoard(mode);
    fireEvent.click(view.getByTestId('lifecycle-action-d5h'));
    hearNews();
    expect(
      view
        .getByTestId('lifecycle-action-d5h')
        .getAttribute('data-preview-edge-top')
    ).toBe('true');
    fireEvent.click(view.getByTestId('lifecycle-wall-undo'));
    hearNews();
    expect(anchor().getAttribute('data-preview-edge-top')).toBe('true');
    expect(view.queryByTestId('lifecycle-wall-commit')).not.toBeNull();
    view.unmount();
  }
});

// regression: quoridor-mode-switch-loses-keyboard-focus
test('changing wall orientation preserves the focused tool button in both variants', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view } = mountBoard(mode);
    const vertical = view.getByTestId('lifecycle-mode-v');
    vertical.focus();
    fireEvent.click(vertical);
    expect(view.getByTestId('lifecycle-mode-v')).toBe(vertical);
    expect(vertical.ownerDocument.activeElement).toBe(vertical);
    expect(vertical.getAttribute('aria-pressed')).toBe('true');
    expect(
      view
        .getByTestId('lifecycle-action-d4v')
        .getAttribute('data-preview-edge-right')
    ).toBe('true');
    view.unmount();
  }
});

test('comparing routes keeps the wall pending until the player places or cancels it', () => {
  const { view, anchor, actions } = mountBoard('classic');
  const press = (target: string) => fireEvent.click(view.getByTestId(target));
  const trigger = view.getByTestId('compare-routes');
  press('compare-routes');
  expect(view.getByTestId('route-0')).toHaveAccessibleName(
    'South red circle distance 8 now, 9 with this wall'
  );
  expect(view.getByTestId('route-0')).toHaveTextContent('8→9');
  expect(
    view.getByText('Steps before and after this wall, ignoring pawns.')
  ).toBeDefined();
  press('route-1');
  press('show-route');
  expect(trigger).toHaveAccessibleName(
    'Compare routes. North gold diamond distance 8 now, 9 with this wall'
  );
  expect(anchor()).toHaveAttribute('data-preview-edge-top', 'true');
  press('compare-routes');
  expect(view.getByTestId('route-1')).toHaveAttribute('aria-pressed', 'true');
  press('hide-route');
  expect(trigger).toHaveAccessibleName('Compare routes');
  expect(view.queryByRole('dialog')).toBeNull();
  expect(anchor()).toHaveAttribute('data-preview-edge-top', 'true');
  expect(actions).toEqual([]);
  press('lifecycle-wall-commit');
  expect(actions).toEqual(['d4h']);
  view.unmount();
});

test('a crossing wall never counts as a route change and cancelling restores current distances', () => {
  const { view, anchor, actions } = mountBoard('classic', ['d4v']);
  const press = (id: string) => fireEvent.click(view.getByTestId(id));
  try {
    expect(anchor()).toHaveAccessibleName(/crosses another wall/);
    press('compare-routes');
    expect(view.getByTestId('route-0')).toHaveAccessibleName(
      'South red circle distance 8'
    );
    expect(
      view.getByText('Steps left to the goal, ignoring pawns.')
    ).toBeDefined();
    press('show-route');
    press('lifecycle-action-e5h');
    const trigger = view.getByTestId('compare-routes');
    expect(trigger).toHaveAccessibleName(/8 now, 9 with this wall/);
    fireEvent.keyDown(view.getByTestId('lifecycle-action-e5h'), {
      key: 'Escape',
    });
    expect(trigger).toHaveAccessibleName(
      'Compare routes. South red circle distance 8'
    );
    expect(actions).toEqual([]);
  } finally {
    view.unmount();
  }
});

test('wall history restores anchors and directions locally and commits only the final plan', () => {
  for (const mode of ['classic', 'hill'] as const) {
    const { view, anchor, actions } = mountBoard(mode);
    fireEvent.click(view.getByTestId('compare-routes'));
    fireEvent.click(view.getByTestId('route-1'));
    expect(view.getByTestId('route-1').getAttribute('aria-pressed')).toBe(
      'true'
    );
    fireEvent.click(view.getByTestId('route-1'));
    expect(view.queryByTestId('undo-round')).toBeNull();
    expect(actions).toEqual([]);
    fireEvent.keyDown(anchor(), { key: 'r' });
    const vertical = view.getByTestId('lifecycle-action-d4v');
    expect(vertical.getAttribute('data-preview-edge-right')).toBe('true');
    fireEvent.click(view.getByTestId('lifecycle-action-d5v'));
    fireEvent.keyDown(vertical, { key: 'Backspace' });
    expect(vertical.getAttribute('data-preview-edge-right')).toBe('true');
    fireEvent.click(view.getByTestId('lifecycle-wall-undo'));
    expect(anchor().getAttribute('data-preview-edge-top')).toBe('true');
    expect(view.queryByTestId('lifecycle-wall-undo')).toBeNull();
    expect(actions).toEqual([]);
    fireEvent.click(view.getByTestId('lifecycle-wall-commit'));
    expect(actions).toEqual(['d4h']);
    view.unmount();
  }
});
