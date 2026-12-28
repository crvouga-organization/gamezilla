import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Summary } from '@product/ui-records-client/summary';

// regression: health-4043-daily-figures-grow-when-read
test('a figure has its line of room while it is still being read', () => {
  const view = renderWithI18n(() => (
    <>
      <Summary
        state="pending"
        label="Streak"
        testId="waiting"
        figures={[{ label: 'Days in a row' }]}
      />
      <Summary
        state="ready"
        label="Streak"
        testId="read"
        figures={[{ label: 'Days in a row', value: 3 }]}
      />
    </>
  ));
  const figure = (testId: string): Element | null =>
    view.getByTestId(testId).querySelector('dd');

  expect(
    figure('waiting')?.querySelector('[data-activity-indicator]')
  ).not.toBe(null);
  expect(figure('read')?.textContent).toBe('3');
  expect(figure('waiting')?.className).toBe(figure('read')?.className ?? '');
  expect(figure('read')?.classList).toContain('holdsLines1');
});
