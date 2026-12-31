import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { FrameStatusView } from '@product/game-session-client/game-frame-status-view';
import type { FrameStatus } from '@product/game-session-client/game-frame-view-types';

import { screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

test('an empty arena status preserves its announcement without painting a pill', () => {
  // regression: arena-empty-status-pill
  const [sending, setSending] = createSignal(false);
  const status = (): FrameStatus => ({
    lineup: 'Left: Avery. Right: Jordan.',
    description: '',
    plainTurn: false,
    actor: 'viewer',
    ready: false,
    sending: sending(),
    minutes: 0,
    increment: 0,
  });
  renderWithI18n(() => (
    <TaskContext scope="content">
      <FrameStatusView status={status()} context="real-time" />
    </TaskContext>
  ));
  const words = () => screen.getByTestId('game-session-status');
  expect(words()).toHaveTextContent('Left: Avery. Right: Jordan.');
  expect(words().closest('[data-spoken-only="true"]')).not.toBeNull();
  setSending(true);
  flush();
  expect(words()).toHaveTextContent('Sending choice…');
  expect(words().closest('[data-spoken-only="true"]')).toBeNull();
});

// regression: seat-changes-not-read-out
test('a listener is told who sits where as soon as it changes, also under the same words', () => {
  const [lineup, setLineup] = createSignal(
    'White: Avery. Black: Invited person: Jordan.'
  );
  renderWithI18n(() => (
    <TaskContext scope="content">
      <FrameStatusView
        status={{
          lineup: lineup(),
          description: 'Waiting for participants and readiness.',
          plainTurn: true,
          actor: 'none',
          ready: false,
          sending: false,
          minutes: 0,
          increment: 0,
        }}
      />
    </TaskContext>
  ));
  const words = () => screen.getByTestId('game-session-status').textContent;
  expect(words()).toBe(
    'White: Avery. Black: Invited person: Jordan. Waiting for participants and readiness.'
  );
  setLineup('White: Avery. Black: Jordan.');
  flush();
  expect(words()).toBe(
    'White: Avery. Black: Jordan. Waiting for participants and readiness.'
  );
});
