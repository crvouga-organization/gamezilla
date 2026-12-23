import { expect, test } from 'bun:test';
import {
  buildStage1DomProbeScript,
  parseActFailures,
} from '@platform/ui-quality-shared/browser-probes';

const finding = {
  rule: '23a2a8',
  target: 'main img',
  title: 'Image has no name',
  wcag: ['1.1.1'],
};

test('incomplete and sparse browser findings cannot turn an interrupted audit into a passing screen', () => {
  const sparse = new Array<string>(2);
  sparse[0] = '1.1.1';
  const inherited: unknown = Object.create(finding);
  for (const invalid of [
    undefined,
    null,
    false,
    {},
    [null],
    new Array(1),
    [finding, inherited],
    ...['rule', 'title', 'target', 'wcag'].flatMap((key) =>
      ['  ', null, 1].map((value) => [finding, { ...finding, [key]: value }])
    ),
    ...[[], sparse, ['1.1.1', ' '], ['1.1.1', null]].map((wcag) => [
      { ...finding, wcag },
    ]),
  ]) {
    expect(() => parseActFailures(invalid)).toThrow('accessibility');
  }
  expect(parseActFailures([])).toEqual([]);
});

test('the audit retains every failure in order even when the source array is reused', () => {
  const wcag = ['1.1.1', '4.1.2'];
  const raw = [
    { ...finding, wcag },
    { ...finding, target: 'footer img' },
  ];
  const results = parseActFailures(raw);
  wcag.pop();
  raw.pop();
  expect(results).toEqual([
    { ...finding, wcag: ['1.1.1', '4.1.2'] },
    { ...finding, target: 'footer img' },
  ]);
});

test('only positive integral viewport dimensions can be embedded in a DOM audit', () => {
  for (const size of [
    0,
    -1,
    1.25,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(() => buildStage1DomProbeScript(size, 400)).toThrow('viewport');
    expect(() => buildStage1DomProbeScript(400, size)).toThrow('viewport');
  }
  expect(buildStage1DomProbeScript(390, 844)).toEndWith('})(390, 844)');
});
