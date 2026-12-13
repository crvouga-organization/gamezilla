import { expect, test } from 'bun:test';
import { commitNavigation } from '../src/semantic-navigation';

test.each(['destination', 'within-page'] as const)(
  'navigation focus when committing a %s change',
  (scope) => {
    const control = document.createElement('input');
    document.body.append(control);
    try {
      control.focus();
      expect(document.activeElement).toBe(control);
      let commits = 0;
      commitNavigation(scope, () => {
        commits += 1;
        expect(document.activeElement === control).toBe(
          scope === 'within-page'
        );
      });
      expect(commits).toBe(1);
    } finally {
      control.remove();
    }
  }
);
