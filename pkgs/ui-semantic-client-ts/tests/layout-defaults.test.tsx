import { expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { flush } from 'solid-js';
import { Related } from '../src/semantic-section';
import { relatedPlan, sectionPlan } from '../src/structure-policy';
import { TaskContext } from './task-context';

test('a heading row lets its action move under a long sentence', () => {
  expect(sectionPlan('heading').wrap).toBe(true);
  expect(sectionPlan('bar').wrap).toBeUndefined();
});

test.each(['statistics', 'totals'] as const)(
  'figures and peer choices fit their content instead of fixed columns (%s)',
  (relationship) => {
    expect(relatedPlan(relationship).fit).toBe(true);
    expect(relatedPlan(relationship).columns).toBeUndefined();
    const view = renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <Related relationship={relationship} testId="figures">
          <span>1+0</span>
          <span>2+1</span>
          <span>3+0</span>
          <span>3+2</span>
        </Related>
      </TaskContext>
    ));
    try {
      flush();
      const figures = view.getByTestId('figures');
      expect(figures.getAttribute('data-related')).toBe('fit');
      expect(figures.className).toContain('flex-wrap');
      expect(figures.className).not.toContain('grid-cols');
    } finally {
      view.unmount();
    }
  }
);
