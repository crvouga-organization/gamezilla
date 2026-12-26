import { expect, test } from 'bun:test';
import { CAPTURE } from '@product/chess-board-harness/positions';
import { Chess } from 'chess.js';
import {
  accessibilityActionScript,
  accessibilityScriptLiteral,
} from './browser/accessibility-script';

test('accessibilityScriptLiteral preserves values while escaping script breakout characters', () => {
  const hostile = '</script><SCRIPT><!-- -->\u2028\u2029"\'\\\n\u0000';
  const literal = accessibilityScriptLiteral(hostile);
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

test('accessibilityScriptLiteral round-trips board FEN fixtures without raw slashes', () => {
  const expected = new Chess(CAPTURE);
  expected.move({ from: 'e4', to: 'd5' });
  const fixtures = [
    '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1',
    '1n5k/P7/8/8/8/8/8/6K1 w - - 0 1',
    CAPTURE,
    expected.fen(),
  ];
  for (const fen of fixtures) {
    const literal = accessibilityScriptLiteral(fen);
    expect(JSON.parse(literal)).toBe(fen);
    expect(literal.includes('/')).toBe(false);
  }
});

test('accessibilityActionScript wraps board actions without unescaped breakout sequences', () => {
  const hostileFen = '8/8/8/8/8/8/8/8 </script>\u2028\u2029';
  const script = accessibilityActionScript(
    `window.boardExample.reset({fen:${accessibilityScriptLiteral(hostileFen)},orientation:${accessibilityScriptLiteral('white')}})`
  );
  const page = `<script>${script}</script>`;
  expect(script).toContain(accessibilityScriptLiteral(hostileFen));
  expect(script).toContain('return window.boardExample.paint();');
  expect(script.includes('</script>')).toBe(false);
  expect(script.includes('\u2028')).toBe(false);
  expect(script.includes('\u2029')).toBe(false);
  expect(page.match(/<script\b/gi)).toEqual(['<script']);
  expect(page.match(/<\/script>/gi)).toEqual(['</script>']);
});
