import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { markTight } from '../src/game-turn-pill/tight-line';

const stage = await Bun.file(
  join(
    import.meta.dir,
    '..',
    'src',
    'game-session-layout',
    'stage-glance.module.css'
  )
).text();

function line(content: number, box: number) {
  const node = document.createElement('div');
  Object.defineProperty(node, 'scrollHeight', { value: content });
  Object.defineProperty(node, 'clientHeight', { value: box });
  return node;
}

test('a status line whose words need more lines than its clamp is marked tight', () => {
  const long = line(55, 44);
  const short = line(36, 44);
  markTight(long);
  markTight(short);
  expect(long.hasAttribute('data-tight')).toBe(true);
  expect(short.hasAttribute('data-tight')).toBe(false);
});

test('the short phone band sets a tight line smaller on a third line instead of cutting its end', () => {
  const rule = stage
    .split('}')
    .find((body) =>
      body.includes(
        '[data-turn-pill-words] > [data-turn-pill-line][data-tight]'
      )
    );
  expect(rule).toContain('-webkit-line-clamp: 3');
  expect(rule).toContain('font-size: var(--ui-font-size-xs)');
});
