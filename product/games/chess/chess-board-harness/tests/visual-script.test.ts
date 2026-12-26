import { expect, test } from 'bun:test';
import {
  CAPTURE,
  CAPTURED,
  REPLACEMENT,
} from '@product/chess-board-harness/positions';
import {
  visualActionScript,
  visualScriptLiteral,
} from './browser/visual-script';

test('visualScriptLiteral preserves values while escaping script breakout characters', () => {
  const hostile = '</script><SCRIPT>\u2028\u2029"\'\\\n\u0000';
  const literal = visualScriptLiteral(hostile);
  expect(JSON.parse(literal)).toBe(hostile);
  expect(literal.includes('<')).toBe(false);
  expect(literal.includes('>')).toBe(false);
  expect(literal.includes('/')).toBe(false);
  expect(literal.includes('</script>')).toBe(false);
  expect(literal.includes('\u2028')).toBe(false);
  expect(literal.includes('\u2029')).toBe(false);
  expect(literal.includes('\n')).toBe(false);
  expect(literal.includes('\u0000')).toBe(false);
});

test('visualScriptLiteral round-trips board FEN fixtures without raw slashes', () => {
  for (const fen of [CAPTURE, CAPTURED, REPLACEMENT]) {
    const literal = visualScriptLiteral(fen);
    expect(JSON.parse(literal)).toBe(fen);
    expect(literal.includes('/')).toBe(false);
  }
});

test('visualActionScript wraps board actions without unescaped breakout sequences', () => {
  const hostileFen = '8/8/8/8/8/8/8/8 </script>\u2028\u2029';
  const script = visualActionScript(
    `window.boardExample.reset({fen: ${visualScriptLiteral(hostileFen)}})`
  );
  const page = `<script>${script}</script>`;
  expect(script).toContain(visualScriptLiteral(hostileFen));
  expect(script).toContain('return window.boardExample.paint();');
  expect(script.includes('</script>')).toBe(false);
  expect(script.includes('\u2028')).toBe(false);
  expect(script.includes('\u2029')).toBe(false);
  expect(page.match(/<script\b/gi)).toEqual(['<script']);
  expect(page.match(/<\/script>/gi)).toEqual(['</script>']);
});
