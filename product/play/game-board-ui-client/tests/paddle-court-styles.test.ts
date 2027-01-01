import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { opacity as visibility } from '@platform/ui-shared/scale';

const read = (file: string) =>
  readFileSync(join(import.meta.dirname, '../src', file), 'utf8');
function rule(file: string, selector: string): string {
  const css = read(file);
  const open = css.indexOf('{', css.indexOf(`${selector} {`));
  return css.slice(open + 1, css.indexOf('}', open));
}
test('the control covers half the court without capturing pointer events', () => {
  expect(rule('paddle-court/paddle-court.module.css', '.half')).toMatch(
    /position:\s*absolute;[\s\S]*width:\s*50%;[\s\S]*pointer-events:\s*none;/
  );
});
// regression: pong-steering-lays-out-the-whole-screen
test('a steering slider sized by its half of the court moves its thumb without laying out the screen around it', () => {
  const half = rule('paddle-court/paddle-court.module.css', '.half');
  expect(half).toMatch(/top:\s*0;\s*bottom:\s*0;\s*width:\s*50%;/);
  expect(half).toMatch(/contain:\s*(?:size layout|strict);/);
});
test('the short landscape scoreboard is hidden by default', () => {
  expect(
    rule(
      'paddle-court/paddle-court.module.css',
      '.frame[data-scoreboard="short-landscape"] > .scoreboard'
    )
  ).toMatch(/display:\s*none;/);
});
test('the score keeps its contrast and side labels remain legible', () => {
  const opacity = /opacity: ([\d.]+)/.exec(
    rule('paddle-court/paddle-court.module.css', '.score')
  )?.[1];
  expect(Number(opacity)).toBeGreaterThanOrEqual(0.7);
  const score = rule('paddle-court/paddle-court.module.css', '.score');
  expect(score).toMatch(/color:\s*var\(--ui-color-text\);/);
  expect(Number(/opacity: ([\d.]+)/.exec(score)?.[1])).toBeGreaterThanOrEqual(
    0.9
  );
  expect(score).toMatch(/font-size:\s*var\(--ui-font-size-2xl\);/);
  expect(rule('paddle-court/paddle-court.module.css', '.own')).toMatch(
    /font-size:\s*var\(--ui-font-size-sm\);/
  );
});
// regression: pong-drag-lane-unexplained-band
test('only the held or keyboard-focused side lights its own drag lane', () => {
  const lane = rule('paddle-court/paddle-court.module.css', '.lane');
  expect(lane).toMatch(/opacity:\s*0;/);
  const css = read('paddle-court/paddle-court.module.css');
  for (const side of ['first', 'second']) {
    const ownLane = `.lane[data-side="${side}"]`;
    expect(css).toContain(`.court[data-held-${side}="true"] ${ownLane}`);
    expect(css).toContain(
      `.stage:has(.half[data-side="${side}"] :focus-visible) ${ownLane}`
    );
  }
  expect(css).not.toContain('.stage:active .lane');
  expect(css).toMatch(
    /\.lane\[data-side="second"\] \{\s*opacity: var\(--ui-opacity-muted\);/
  );
  expect(visibility.muted).toBe(0.55);
});
