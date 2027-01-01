import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (file: string) =>
  readFileSync(join(import.meta.dirname, '../src', file), 'utf8');
function rule(file: string, selector: string): string {
  const css = read(file);
  const open = css.indexOf('{', css.indexOf(`${selector} {`));
  return css.slice(open + 1, css.indexOf('}', open));
}
test('overlaid paddle controls retain the focus ring and hide the slider thumb', () => {
  const thumb = rule(
    'range-control/range-control.module.css',
    '.vertical[data-paddle][data-overlay="true"]::-webkit-slider-thumb'
  );
  expect(thumb).toMatch(/width:\s*0;/);
  expect(
    rule(
      'range-control/range-control.module.css',
      '.vertical[data-paddle][data-overlay="true"]:focus-visible'
    )
  ).toMatch(
    /outline:\s*var\(--ui-ring-edge\) solid var\(--ui-color-focus-ring\)/
  );
});
