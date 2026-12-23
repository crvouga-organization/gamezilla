import { describe, expect, test } from 'bun:test';
import {
  type LanguageManifest,
  languageViolations,
  type NativeFiles,
  nativeGraphViolations,
  nativeSourceViolations,
} from './language-boundaries';

const WORKSPACE = new Map<string, LanguageManifest>([
  [
    '@platform/clock-shared-swift',
    { language: 'swift', platforms: ['linux', 'macos', 'ios'] },
  ],
  ['@platform/apple-only-client-swift', { language: 'swift', platforms: ['ios'] }],
  ['@platform/value-shared', { language: 'typescript' }],
  ['@platform/game-protocol', { language: 'neutral' }],
]);

const options = { tier: 'platform', workspace: WORKSPACE };

const violations = (manifest: LanguageManifest) =>
  languageViolations(manifest, options);

test('the language is declared, registered and supported', () => {
  expect(violations({ name: '@platform/a-shared' })).toEqual([
    expect.stringContaining('declares no language'),
  ]);
  expect(violations({ name: '@platform/a-shared-zig', language: 'zig' })).toEqual([
    expect.stringContaining('declares no language'),
  ]);
  expect(
    violations({
      name: '@platform/a-shared-rust',
      language: 'rust',
      platforms: ['linux'],
    })
  ).toEqual([expect.stringContaining('rust is reserved, not supported yet')]);
});

describe('platforms and dependencies', () => {
  test('native packages declare known platforms', () => {
    expect(
      violations({ name: '@platform/a-shared-swift', language: 'swift' })
    ).toEqual(['swift packages declare "platforms" (package-hosts.ts)']);
    expect(
      violations({
        name: '@platform/a-shared-swift',
        language: 'swift',
        platforms: ['android'],
      })
    ).toEqual([
      '"platforms" names android, which package-hosts.ts does not know',
    ]);
  });

  test('a package builds only for platforms its dependencies build for', () => {
    expect(
      violations({
        name: '@platform/a-client-swift',
        language: 'swift',
        platforms: ['ios'],
        dependencies: { '@platform/clock-shared-swift': 'workspace:*' },
      })
    ).toEqual([]);
    expect(
      violations({
        name: '@platform/a-shared-swift',
        language: 'swift',
        platforms: ['linux', 'ios'],
        dependencies: { '@platform/apple-only-client-swift': 'workspace:*' },
      })
    ).toEqual([
      'builds for linux, which its dependency @platform/apple-only-client-swift does not (ios)',
    ]);
  });
});

describe('platforms and dependencies', () => {
  test('implementations meet only through language-neutral packages', () => {
    expect(
      violations({
        name: '@platform/a-shared-swift',
        language: 'swift',
        platforms: ['linux'],
        dependencies: {
          '@platform/game-protocol': 'workspace:*',
          '@platform/value-shared': 'workspace:*',
        },
        devDependencies: { '@platform/value-shared': 'workspace:*' },
      })
    ).toEqual([
      'swift package depends on the typescript package @platform/value-shared: implementations meet only through language-neutral packages',
    ]);
    expect(
      violations({
        name: '@platform/game-rules',
        language: 'neutral',
        dependencies: { '@platform/value-shared': 'workspace:*' },
      })
    ).toEqual([
      'a language-neutral package depends on the typescript package @platform/value-shared; neutral contracts depend only on neutral ones',
    ]);
  });

  test('tiers hold for every language', () => {
    expect(
      languageViolations(
        {
          name: '@platform/a-shared-swift',
          language: 'swift',
          platforms: ['linux'],
          dependencies: { '@product/b-shared-swift': 'workspace:*' },
          devDependencies: { '@apps/c-client-swift': 'workspace:*' },
        },
        options
      )
    ).toEqual([
      'dependencies names @product/b-shared-swift: platform/ depend only on platform/',
      'devDependencies names the app @apps/c-client-swift: nothing outside apps/ depends on an app',
    ]);
  });
});

function native(
  files: Record<string, string>,
  dir = 'apps/a-client-swift'
): NativeFiles {
  return {
    dir,
    files: Object.keys(files),
    read: (path) => files[path] ?? '',
    packagesByDir: new Map([
      ['platform/clock-shared-swift', '@platform/clock-shared-swift'],
    ]),
  };
}

const PBXPROJ = (path: string) =>
  `isa = XCLocalSwiftPackageReference;\n\t\t\trelativePath = "${path}";\n`;

const SWIFT_APP: LanguageManifest = {
  language: 'swift',
  dependencies: { '@platform/clock-shared-swift': 'workspace:*' },
};

describe('the native graph is the package.json graph', () => {
  test('an Xcode project references exactly the declared Swift packages', () => {
    expect(
      nativeGraphViolations(
        SWIFT_APP,
        native({
          'a.xcodeproj/project.pbxproj': PBXPROJ(
            '../../platform/clock-shared-swift'
          ),
        })
      )
    ).toEqual([]);
    expect(
      nativeGraphViolations(
        { language: 'swift' },
        native({
          'a.xcodeproj/project.pbxproj': PBXPROJ(
            '../../platform/clock-shared-swift'
          ),
        })
      )
    ).toEqual([
      'a.xcodeproj/project.pbxproj depends on @platform/clock-shared-swift; declare it in package.json "dependencies" so Turborepo\'s graph has the edge',
    ]);
    expect(
      nativeGraphViolations(
        SWIFT_APP,
        native({ 'a.xcodeproj/project.pbxproj': '' })
      )
    ).toEqual([
      'package.json depends on @platform/clock-shared-swift, which no Package.swift or Xcode project references',
    ]);
  });
});

describe('the native graph is the package.json graph', () => {
  test('a local reference resolves to a workspace package', () => {
    expect(
      nativeGraphViolations(
        { language: 'swift' },
        native(
          { 'Package.swift': '.package(path: "../../product/elsewhere")' },
          'platform/b-shared-swift'
        )
      )
    ).toEqual([
      'Package.swift references ../../product/elsewhere, which is not a workspace package',
    ]);
    expect(
      nativeGraphViolations(
        SWIFT_APP,
        native(
          {
            'Package.swift':
              '.package(name: "Clock", path: "../clock-shared-swift")',
          },
          'platform/b-shared-swift'
        )
      )
    ).toEqual([]);
  });
});

describe('the native graph is the package.json graph', () => {
  test('remote packages pin their versions in a committed Package.resolved', () => {
    const remote = '.package(url: "https://example.com/a.git", from: "1.0.0")';
    expect(
      nativeGraphViolations(
        { language: 'swift' },
        native({ 'Package.swift': remote })
      )
    ).toEqual([
      'Package.swift has remote packages; commit Package.resolved so every build resolves the same versions',
    ]);
    expect(
      nativeGraphViolations(
        { language: 'swift' },
        native({ 'Package.swift': remote, 'Package.resolved': '{}' })
      )
    ).toEqual([]);
  });

  test('a Swift package has a native manifest', () => {
    expect(
      nativeGraphViolations(
        { language: 'swift' },
        native({ 'src/a.swift': '' })
      )
    ).toEqual([
      'a Swift package has a Package.swift or one .xcodeproj at its root',
    ]);
    expect(
      nativeGraphViolations({ language: 'typescript' }, native({}))
    ).toEqual([]);
  });
});

describe('native sources', () => {
  test('source stays flat', () => {
    expect(
      nativeSourceViolations(
        { language: 'swift', platforms: ['ios'] },
        native({ 'src/a.swift': '', 'src/screens/b.swift': '' })
      )
    ).toEqual([
      'src/screens/b.swift: src must be flat; split a vertical slice into its own package',
    ]);
  });

  test('code built for Linux imports no Apple-only framework', () => {
    expect(
      nativeSourceViolations(
        {
          language: 'swift',
          category: 'isomorphic',
          platforms: ['linux', 'ios'],
        },
        native({
          'src/a.swift':
            'import Foundation\nimport Synchronization\n@preconcurrency import Combine\n',
        })
      )
    ).toEqual(['src/a.swift imports Combine, which does not exist on Linux']);
  });

  test('isomorphic code imports no UI framework, wherever it builds', () => {
    expect(
      nativeSourceViolations(
        { language: 'swift', category: 'isomorphic', platforms: ['ios'] },
        native({ 'src/a.swift': 'import SwiftUI\n' })
      )
    ).toEqual(['src/a.swift imports SwiftUI: isomorphic code draws nothing']);
    expect(
      nativeSourceViolations(
        { language: 'swift', category: 'client', platforms: ['ios'] },
        native({
          'src/a.swift': 'import SwiftUI\n',
          'tests/b.swift': 'import XCTest\n',
        })
      )
    ).toEqual([]);
  });
});
