import { describe, expect, test } from 'bun:test';
import { ciFilters, hostFilters, hostsOf } from './package-hosts';

const globs = ['apps/*', 'product/*/*', 'product/games/*/*', 'platform/*/*'];
const filters = [
  '--filter=./apps/*',
  '--filter=./product/*/*',
  '--filter=./product/games/*/*',
  '--filter=./platform/*/*',
];
const portable = { name: '@platform/clock-shared' };
const linuxSwift = {
  name: '@platform/clock-shared-swift',
  platforms: ['linux', 'macos', 'ios'],
};
const appleOnly = {
  name: '@apps/client-swift',
  platforms: ['ios'],
};

describe('ciFilters', () => {
  test('keeps a package that declares no platforms', () => {
    expect(hostsOf(portable)).toEqual(['linux']);
    expect(ciFilters([portable], globs)).toEqual(filters);
  });

  test('omits every package that declares platforms, including linux swift', () => {
    expect(hostsOf(linuxSwift)).toEqual(['linux', 'macos']);
    expect(hostsOf(appleOnly)).toEqual(['macos']);
    expect(ciFilters([linuxSwift, appleOnly], globs)).toEqual([
      ...filters,
      '--filter=!@platform/clock-shared-swift',
      '--filter=!@apps/client-swift',
    ]);
    expect(hostFilters([linuxSwift, appleOnly], 'linux', globs)).toEqual([
      ...filters,
      '--filter=!@apps/client-swift',
    ]);
  });
});

test('CI filters preserve nested exclusions', () => {
  expect(ciFilters([portable], [...globs, '!product/tools/*'])).toEqual([
    ...filters,
    '--filter=!./product/tools/*',
  ]);
});
