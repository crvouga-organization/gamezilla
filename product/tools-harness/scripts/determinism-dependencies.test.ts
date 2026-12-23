import { expect, test } from 'bun:test';
import { dependencyViolations } from './determinism-dependencies';

test('id, date and random libraries are refused in every package and dependency kind', () => {
  for (const kind of ['dependencies', 'devDependencies', 'peerDependencies'])
    expect(
      dependencyViolations('platform/a-shared', { [kind]: { uuid: '9' } })
    ).toEqual([expect.stringContaining('depends on uuid')]);
  for (const name of ['nanoid', 'ulid', 'moment', 'dayjs', 'luxon', 'lodash'])
    expect(
      dependencyViolations('product/a-server', {
        dependencies: { [name]: '1' },
      })
    ).toHaveLength(1);
});

test('a driver with a clock of its own is confined to the package that wraps it', () => {
  expect(
    dependencyViolations('platform/auth-inhouse-server', {
      dependencies: { jose: '6' },
    })
  ).toEqual([]);
  expect(
    dependencyViolations('product/chess-shared', {
      dependencies: { jose: '6' },
    })
  ).toEqual([expect.stringContaining('only platform/auth-inhouse-server')]);
});

test('ordinary dependencies and workspace packages pass', () => {
  expect(
    dependencyViolations('platform/a-shared', {
      dependencies: { '@platform/clock-shared': 'workspace:*', 'solid-js': '2' },
    })
  ).toEqual([]);
});
