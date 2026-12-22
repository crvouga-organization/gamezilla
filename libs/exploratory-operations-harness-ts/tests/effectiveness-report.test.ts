import { expect, test } from 'bun:test';
import { measureFindings } from '@libs/exploratory-findings-server-ts/effectiveness';
import { EXPLORATORY_LABELS } from '@libs/exploratory-findings-server-ts/finding-labels';
import { effectivenessReport } from '../src/effectiveness-report';
import { finding, RECENT_GENERATIONS, state } from './health-facts';

const REPORT = effectivenessReport(
  'example/repo',
  measureFindings([finding(['finding:product-bug'])]),
  state(RECENT_GENERATIONS).history
);

test('every query in the report asks for labels that exist', () => {
  const known = new Set(EXPLORATORY_LABELS.map(({ name }) => name));
  const asked = [...REPORT.matchAll(/label:"([^"]+)"/g)].map(
    ([, name]) => name ?? ''
  );
  expect(asked.length).toBeGreaterThan(10);
  expect(asked.filter((name) => !known.has(name))).toEqual([]);
  expect(REPORT).not.toContain('undefined');
});

test('the report adds up what comparing with a real stack showed', () => {
  expect(REPORT).toContain('16 behave alike, 6 say nothing');
  expect(
    effectivenessReport('example/repo', measureFindings([]), null)
  ).toContain('nothing compared');
});
