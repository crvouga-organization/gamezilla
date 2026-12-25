import { afterEach, expect, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { HistoryPlyCluster } from '@product/game-puzzle-client/puzzle-move-history-ply';
import { PuzzleRating } from '@product/game-puzzle-client/puzzle-rating';
import { PuzzleStatusHeader } from '@product/game-puzzle-client/puzzle-status-header';

import { cleanup, render, screen } from '@solidjs/testing-library';

afterEach(cleanup);

test('the rating badge paints from its intent, not token names', () => {
  // regression: puzzle-rating-chip-token-as-css
  render(() => <PuzzleRating rating={1500} current testId="chip" />);
  const chip = screen.getByTestId('chip');
  expect(chip.getAttribute('data-component')).toBe('Badge');
  expect(chip.getAttribute('data-intent')).toBe('brand');
  expect(chip.getAttribute('style') ?? '').not.toContain('tint');
  expect(chip.textContent).toBe('1500');
});

test('the current move is highlighted by classes, not token names', () => {
  // regression: puzzle-move-highlight-token-as-css
  render(() => (
    <HistoryPlyCluster
      ply={{
        plyIndex: 0,
        solveIdxAfter: 1,
        label: 'Qxf3',
        before: 'a position',
      }}
      selectedSolveIdx={1}
      interactive
      writing={{
        notation: () => '',
        format: (label) => label,
        moveNumber: () => '52.',
      }}
      onSeek={() => undefined}
    />
  ));
  const chip = screen.getByTestId('chess-puzzle-move-ply-0');
  expect(chip.getAttribute('aria-pressed')).toBe('true');
  // regression: puzzle-move-highlight-reads-as-correct
  expect(chip.querySelector('.bg-success-surface')).toBeNull();
  const fill = chip.querySelector('.bg-tint-subtle');
  expect(fill).not.toBeNull();
  expect(fill?.getAttribute('style') ?? '').not.toContain('tint');
  const san = chip.querySelector('code');
  expect(san?.className).toContain('text-tint');
  expect(san?.className).not.toContain('text-success');
  expect(san?.getAttribute('style') ?? '').not.toContain('tint');
});

test('a two-line status prompt grows its row instead of overlapping the companion', () => {
  // regression: puzzle-status-overlaps-companion
  const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
  render(() => (
    <I18nProvider i18n={i18n}>
      <TaskContext scope="content" viewport={{ width: 390, height: 640 }}>
        <PuzzleStatusHeader kind="started" solverSide="White" />
      </TaskContext>
    </I18nProvider>
  ));
  const row = screen.getByTestId('chess-puzzle-status-row');
  expect(row.contains(screen.getByTestId('chess-puzzle-status-label'))).toBe(
    true
  );
  expect(row.getAttribute('style') ?? '').not.toMatch(/(^|;)\s*height:/);
  expect(row.className).not.toMatch(/(^|\s)h-/);
});

// regression: puzzle-status-label-moves-after-loading
test('the loading headline starts where the loaded one does', () => {
  const marksBeforeLabel = (kind: 'loading' | 'started'): number => {
    const i18n = setupI18n({ locale: 'en', messages: { en: {} } });
    render(() => (
      <I18nProvider i18n={i18n}>
        <TaskContext scope="content" viewport={{ width: 390, height: 640 }}>
          <PuzzleStatusHeader kind={kind} />
        </TaskContext>
      </I18nProvider>
    ));
    const label = screen.getByTestId('chess-puzzle-status-label');
    const before = [...(label.parentElement?.children ?? [])].indexOf(label);
    cleanup();
    return before;
  };
  expect(marksBeforeLabel('loading')).toBe(marksBeforeLabel('started'));
});
