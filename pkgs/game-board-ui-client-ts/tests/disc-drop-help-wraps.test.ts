import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(
  join(
    import.meta.dirname,
    '../src/disc-drop-board/disc-drop-board.module.css'
  ),
  'utf8'
);

function rules(selector: string): string[] {
  return css
    .split('}')
    .filter((block) => block.slice(0, block.indexOf('{')).includes(selector))
    .map((block) => block.slice(block.indexOf('{') + 1));
}

// regression: connect-four-keyboard-help-truncates-on-a-phone
test('the keyboard help wraps instead of cutting its instruction short', () => {
  const help = rules('.keyboardHelp');
  expect(help.length).toBeGreaterThan(0);
  for (const body of help) {
    expect(body).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(body).not.toMatch(/white-space:\s*nowrap/);
  }
});
