import { describe, expect, test } from 'bun:test';
import { ciFilters, hostFilters, hostsOf } from './package-hosts';

const flat = ['apps/*', 'libs/*', 'pkgs/*'];
const nested = ['product/*/*', 'product/games/*/*', 'platform/*/*'];
const portable = { name: '@pkgs/clock-shared-ts' };
const linuxSwift = {
  name: '@pkgs/clock-shared-swift',
  platforms: ['linux', 'macos', 'ios'],
};
const appleOnly = {
  name: '@apps/product-client-swift',
  platforms: ['ios'],
};

describe('ciFilters', () => {
  test('keeps a package that declares no platforms', () => {
    expect(hostsOf(portable)).toEqual(['linux']);
    expect(ciFilters([portable], flat)).toEqual([
      '--filter=./apps/*',
      '--filter=./libs/*',
      '--filter=./pkgs/*',
    ]);
  });

  test('omits every package that declares platforms, including linux swift', () => {
    expect(hostsOf(linuxSwift)).toEqual(['linux', 'macos']);
    expect(hostsOf(appleOnly)).toEqual(['macos']);
    expect(ciFilters([linuxSwift, appleOnly], flat)).toEqual([
      '--filter=./apps/*',
      '--filter=./libs/*',
      '--filter=./pkgs/*',
      '--filter=!@pkgs/clock-shared-swift',
      '--filter=!@apps/product-client-swift',
    ]);
    expect(hostFilters([linuxSwift, appleOnly], 'linux', flat)).toEqual([
      '--filter=./apps/*',
      '--filter=./libs/*',
      '--filter=./pkgs/*',
      '--filter=!@apps/product-client-swift',
    ]);
  });
});

test('CI filters include both package depths during the workspace move', () => {
  const moved = { name: '@product/pong-client' };
  const native = { name: '@platform/clock-shared-swift', platforms: ['ios'] };
  expect(ciFilters([moved, native], ['apps/*', ...nested])).toEqual([
    '--filter=./apps/*',
    '--filter=./product/*/*',
    '--filter=./product/games/*/*',
    '--filter=./platform/*/*',
    '--filter=!@platform/clock-shared-swift',
  ]);
  const mixed = [...flat, ...nested, '!product/tools/*'];
  expect(ciFilters([portable, moved], mixed)).toEqual([
    '--filter=./apps/*',
    '--filter=./libs/*',
    '--filter=./pkgs/*',
    '--filter=./product/*/*',
    '--filter=./product/games/*/*',
    '--filter=./platform/*/*',
    '--filter=!./product/tools/*',
  ]);
});
