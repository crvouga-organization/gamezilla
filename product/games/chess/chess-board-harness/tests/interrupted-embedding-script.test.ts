import { expect, test } from 'bun:test';
import { CAPTURE, REPLACEMENT } from '@product/chess-board-harness/positions';
import {
  escapeScriptLiteral,
  interruptedEmbeddingActionScript,
} from './browser/interrupted-embedding-script';

test('escapeScriptLiteral preserves values while escaping script breakout characters', () => {
  const hostile = '</script><!--<SCRIPT>\u2028\u2029"\'\\\n\u0000';
  const literal = escapeScriptLiteral(hostile);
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

test('escapeScriptLiteral round-trips board FENs and orientations without raw slashes', () => {
  for (const value of [CAPTURE, REPLACEMENT, 'white', 'black']) {
    const literal = escapeScriptLiteral(value);
    expect(JSON.parse(literal)).toBe(value);
    expect(literal.includes('/')).toBe(false);
  }
});

test('interruptedEmbeddingActionScript wraps board actions without unescaped breakout sequences', () => {
  const hostileFen = '8/8/8/8/8/8/8/8 </script>\u2028\u2029';
  const hostileOrientation = 'white"</script><!--';
  const script = interruptedEmbeddingActionScript(
    `window.boardExample.reset({fen:${escapeScriptLiteral(hostileFen)},orientation:${escapeScriptLiteral(hostileOrientation)}})`
  );
  const page = `<script>${script}</script>`;
  expect(script).toContain(escapeScriptLiteral(hostileFen));
  expect(script).toContain(escapeScriptLiteral(hostileOrientation));
  expect(script).toContain('return window.boardExample.paint();');
  expect(script.includes('</script>')).toBe(false);
  expect(script.includes('<!--')).toBe(false);
  expect(script.includes('\u2028')).toBe(false);
  expect(script.includes('\u2029')).toBe(false);
  expect(page.match(/<script\b/gi)).toEqual(['<script']);
  expect(page.match(/<\/script>/gi)).toEqual(['</script>']);
});
