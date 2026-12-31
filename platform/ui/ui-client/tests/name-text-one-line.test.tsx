import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NameText } from '@platform/ui-client/name-text';
import { cleanup, render, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const HOSTS_CSS = join(import.meta.dirname, '../src/hosts.css');

// regression: names-break-where-text-keeps-to-one-line
test('a name offers its breaks with a mark that one-line text can refuse', () => {
  render(() => <NameText name="jordan_plays.every-day" />);
  const name = screen.getByTitle('jordan_plays.every-day');
  expect(name.textContent).toBe('jordan_plays.every-day');
  expect(name.querySelectorAll('wbr')).toHaveLength(0);
  const breaks = [...name.querySelectorAll('.nameBreak')];
  expect(breaks.map((mark) => mark.previousSibling?.textContent)).toEqual([
    'jordan_',
    'plays.',
    'every-',
  ]);
  for (const mark of breaks) {
    expect(mark.textContent).toBe('');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
  }
  expect(readFileSync(HOSTS_CSS, 'utf8')).toMatch(
    /\.nameBreak::after \{\s*content: "\\200b";\s*\}/
  );
});
