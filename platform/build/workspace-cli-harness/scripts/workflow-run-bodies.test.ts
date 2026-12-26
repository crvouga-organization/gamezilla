import { expect, test } from 'bun:test';
import { runBodies } from './workflow-run-bodies';

test('extracts inline, quoted, anchored, and block scalar run bodies', () => {
  const workflow = [
    'steps:',
    '  - name: inline',
    '    run: echo hello',
    '  - name: single-quoted',
    "    run: 'echo single'",
    '  - name: double-quoted',
    '    run: "echo double"',
    '  - name: anchored-inline',
    '    run: &cmd echo anchored',
    '  - name: empty',
    '    run:   ',
    '  - name: block',
    '    run: |',
    '      echo line1',
    '',
    '      echo line2',
    '  - name: anchored-block',
    '    run: &blk >-',
    '      echo folded',
    '    if: always()',
  ].join('\n');

  expect(runBodies(workflow)).toEqual([
    'echo hello',
    'echo single',
    'echo double',
    'echo anchored',
    '      echo line1\n\n      echo line2',
    '      echo folded',
  ]);
});

test('ignores run lines containing embedded line terminators', () => {
  expect(runBodies('  run: echo ok\r')).toEqual([]);
  expect(runBodies('  run: echo\u2028ok')).toEqual([]);
  expect(runBodies('  run: echo\u2029ok')).toEqual([]);
});

test('handles long repeated tab runs after run: in linear time', () => {
  const repeatedTabs = '\t'.repeat(200_000);
  expect(runBodies(`run:${repeatedTabs}x\r`)).toEqual([]);
  expect(runBodies(`  run:${repeatedTabs}echo ok`)).toEqual(['echo ok']);
});
