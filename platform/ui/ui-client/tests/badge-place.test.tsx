import { afterEach, expect, test } from 'bun:test';
import { Badge } from '@platform/ui-client/badge';
import { cleanup, render } from '@solidjs/testing-library';

afterEach(cleanup);

test('a badge is never stretched, and its row or column decides where it stands', () => {
  const { container } = render(() => <Badge label="Ready" />);
  const classes =
    container
      .querySelector('[data-component="Badge"]')
      ?.className.split(' ') ?? [];
  expect(classes).toContain('h-fit');
  expect(classes).toContain('w-fit');
  expect(classes.filter((name) => name.startsWith('self-'))).toEqual([]);
});
