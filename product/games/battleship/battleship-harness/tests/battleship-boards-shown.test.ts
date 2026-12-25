import { expect, test } from 'bun:test';
import { boardShownIn } from '@libs/battleship-harness-ts/battleship-boards-shown';

function cell(inner: string): string {
  return `<button data-testid="board-own-a1" data-tone="alert" aria-label="A1 hit" aria-disabled="false">${inner}</button>`;
}

function glyph(inner: string): string {
  return boardShownIn(cell(inner), 'board-own-')['a1']?.glyph ?? '';
}

test('a nested tag cannot leave a script element in a cell glyph', () => {
  expect(glyph('<scr<script>ipt>')).toBe('ipt>');
  expect(glyph('<scr<scr<script>ipt>ipt>')).toBe('ipt>ipt>');
  expect(glyph('✕<scr<script>ipt>✕</script>')).toBe('✕ipt>✕');
});

test('a mark wrapped in markup is still the visible glyph', () => {
  expect(glyph('<span>✕</span>')).toBe('✕');
  expect(glyph(' <b>&amp;</b> ')).toBe('&');
});
