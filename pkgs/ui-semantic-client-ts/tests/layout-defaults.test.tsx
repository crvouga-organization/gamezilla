import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { flush } from 'solid-js';
import { Related } from '../src/semantic-section';
import { relatedPlan, sectionPlan } from '../src/structure-policy';
import { TaskContext } from './task-context';

test('a heading row lets its action move under a long sentence', () => {
  expect(sectionPlan('heading').wrap).toBe(true);
  expect(sectionPlan('bar').wrap).toBeUndefined();
});

test('decision buttons move to their own line before a label wraps', () => {
  // Equal-width choices side by side squeezed "Add person" onto two lines on a
  // 360px sheet; a wrapping row lets a button take its full label first.
  expect(sectionPlan('decisions').wrap).toBe(true);
  expect(sectionPlan('navigation').wrap).toBe(true);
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

test('settings keeps a sticky preview aside and attributes reflow into a multi-column grid', () => {
  const css = readFileSync(
    join(import.meta.dirname, '../src/private-layout.css'),
    'utf8'
  );
  expect(css).toContain('[data-related="attributes"]');
  expect(css).toContain('repeat(auto-fit');
  expect(css).toContain('[data-related="settings"] > :first-child');
  expect(css).toContain('position: sticky');

  const view = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
      <Related relationship="settings" testId="studio">
        <div>Preview</div>
        <Related relationship="attributes" testId="traits">
          <div>Eyes</div>
          <div>Hair</div>
          <div>Mouth</div>
        </Related>
      </Related>
    </TaskContext>
  ));
  try {
    flush();
    expect(view.getByTestId('studio').getAttribute('data-related')).toBe(
      'settings'
    );
    expect(view.getByTestId('traits').getAttribute('data-related')).toBe(
      'attributes'
    );
  } finally {
    view.unmount();
  }
});
