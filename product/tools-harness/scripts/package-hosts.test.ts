import { describe, expect, test } from 'bun:test';
import { ciFilters, hostFilters, hostsOf } from './package-hosts';

const portable = { name: '@platform/clock-shared' };
const linuxSwift = {
  name: '@platform/clock-shared-swift',
  platforms: ['linux', 'macos', 'ios'],
};
const appleOnly = {
  name: '@apps/product-client-swift',
  platforms: ['ios'],
};

describe('ciFilters', () => {
  test('keeps a package that declares no platforms', () => {
    expect(hostsOf(portable)).toEqual(['linux']);
    expect(ciFilters([portable])).toEqual([
      '--filter=./apps/*',
      '--filter=./product/*',
      '--filter=./platform/*',
    ]);
  });

  test('omits every package that declares platforms, including linux swift', () => {
    expect(hostsOf(linuxSwift)).toEqual(['linux', 'macos']);
    expect(hostsOf(appleOnly)).toEqual(['macos']);
    expect(ciFilters([linuxSwift, appleOnly])).toEqual([
      '--filter=./apps/*',
      '--filter=./product/*',
      '--filter=./platform/*',
      '--filter=!@platform/clock-shared-swift',
      '--filter=!@apps/product-client-swift',
    ]);
    expect(hostFilters([linuxSwift, appleOnly], 'linux')).toEqual([
      '--filter=./apps/*',
      '--filter=./product/*',
      '--filter=./platform/*',
      '--filter=!@apps/product-client-swift',
    ]);
  });
});
