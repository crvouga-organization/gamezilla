import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { parseActFailures } from '@pkgs/ui-quality-shared-ts/browser-probes';
import { buildAuditTreeInitScript } from '../scripts/browser-pool';

test('the production minified accessibility bundle detects an unnamed image and propagates audit faults', async () => {
  const window = {};
  runInNewContext(await buildAuditTreeInitScript(), { window });
  const audit: unknown = Reflect.get(window, '__uiQualityAuditTree__');
  if (typeof audit !== 'function') throw new Error('Missing bundled auditor');
  const image = {
    localName: 'img',
    isConnected: true,
    parentElement: null,
    ownerDocument: { defaultView: null },
    closest: () => null,
    querySelectorAll: () => [],
    hasAttribute: () => false,
    getAttribute: () => null,
  };
  const inspect = (root: unknown) =>
    parseActFailures(Reflect.apply(audit, window, [root]));
  expect(inspect(image)).toMatchObject([{ rule: '23a2a8', wcag: ['1.1.1'] }]);
  expect(
    inspect({
      ...image,
      getAttribute: (name: string) => (name === 'alt' ? 'Board' : null),
    })
  ).toEqual([]);
  expect(() => inspect(null)).toThrow();
});

test('an incomplete browser response cannot discard a failed check', () => {
  const failure = {
    rule: 'dialog-name',
    title: 'Missing dialog name',
    target: 'dialog',
    wcag: ['4.1.2'],
  };
  expect(parseActFailures([])).toEqual([]);
  expect(parseActFailures([failure])).toEqual([failure]);
  for (const invalid of [
    null,
    {},
    [null],
    [failure, {}],
    [{ ...failure, rule: ' ' }],
    [{ ...failure, wcag: [] }],
    [{ ...failure, wcag: ['4.1.2', false] }],
  ])
    expect(() => parseActFailures(invalid)).toThrow('accessibility');
});
