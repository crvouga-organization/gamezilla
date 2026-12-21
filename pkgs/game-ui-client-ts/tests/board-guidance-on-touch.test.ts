import { expect, test } from 'bun:test';
import { join } from 'node:path';

const css = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'game-session-layout.module.css'
  )
).text();

// regression: board-guidance-silenced-on-touch-phones
test('board guidance leaves a touch phone by sight only, never from a screen reader', () => {
  const rules = [...css.matchAll(/\[data-board-guidance\][^{]*\{([^}]*)\}/g)];
  expect(rules.length).toBeGreaterThan(0);
  for (const [, body] of rules) {
    expect(body).not.toContain('display: none');
    expect(body).toContain('clip-path: inset(50%)');
  }
});
