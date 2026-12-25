import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { PuzzleStatusHeader } from '@product/game-puzzle-client/puzzle-status-header';
import type { PuzzleStatusKind } from '@product/game-puzzle-shared/status-kind';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';

afterEach(cleanup);

// regression: solving-a-puzzle-pushes-its-status-and-moves-aside
test('words that gain a mark are a fresh run, not the old one pushed along', async () => {
  const [kind, setKind] = createSignal<PuzzleStatusKind>('started');
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <TaskContext scope="content" viewport={{ width: 390, height: 640 }}>
        <PuzzleStatusHeader kind={kind()} solverSide="White" />
      </TaskContext>
    </I18nProvider>
  ));
  const solving = screen.getByTestId('chess-puzzle-status-label');

  setKind('solved');
  await Promise.resolve();

  const solved = screen.getByTestId('chess-puzzle-status-label');
  expect(solved.textContent).toBe('Solved');
  expect(solved).not.toBe(solving);
  expect(solving.isConnected).toBe(false);
});
