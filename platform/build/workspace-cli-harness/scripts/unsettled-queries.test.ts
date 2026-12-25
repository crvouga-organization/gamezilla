import { expect, test } from 'bun:test';
import { unsettledQueryViolations } from './unsettled-queries';

const hook = (body: string) => [
  { path: 'product/play/x/src/use-x.ts', text: body },
];

// regression: screens-flash-default-state-before-local-data-answers
test('a query read without isLoading is refused', () => {
  const violations = unsettledQueryViolations(
    hook('const { rows } = createQuery(() => sql`select 1`);')
  );
  expect(violations).toHaveLength(1);
  expect(violations[0]).toContain('product/play/x/src/use-x.ts:1');
});

test('a destructured isLoading is accepted', () => {
  expect(
    unsettledQueryViolations(
      hook('const { rows, isLoading } = createQuery(() => sql`select 1`);')
    )
  ).toEqual([]);
});

test('a result object whose isLoading is read is accepted', () => {
  expect(
    unsettledQueryViolations(
      hook(
        'const result = createQuery(() => sql`select 1`);\nconst waiting = result.isLoading();'
      )
    )
  ).toEqual([]);
});

test('each query in a file is judged on its own', () => {
  const text = [
    'const { rows, isLoading } = createQuery(() => a);',
    'const { rows: other } = createQuery(() => b);',
  ].join('\n');
  expect(unsettledQueryViolations(hook(text))).toHaveLength(1);
});

test('tests, stories and the primitive itself are not product reads', () => {
  const text = 'const { rows } = createQuery(() => a);';
  for (const path of [
    'product/play/x/tests/use-x.test.tsx',
    'product/play/x/src/x.stories.tsx',
    'platform/sync-engine/sync-engine-client/src/create-query.ts',
  ])
    expect(unsettledQueryViolations([{ path, text }])).toEqual([]);
});

test('a query read through its definition is accepted: reading is a state of its result', () => {
  expect(
    unsettledQueryViolations(
      hook('const record = createQuery(matchRecord, () => ({ userId: id() }));')
    )
  ).toEqual([]);
});

test('a definition-less accessor is still judged even when its first token is a name', () => {
  expect(
    unsettledQueryViolations(
      hook('const rows = createQuery(() => sql`select 1`);')
    )
  ).toHaveLength(1);
});
