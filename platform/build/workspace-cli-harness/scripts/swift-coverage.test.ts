import { expect, test } from 'bun:test';
import { swiftCoverage } from './swift-coverage';

const root = '/checkout/apps/client-swift';

function llvmFile(filename: string, covered: number, count: number) {
  return { filename, summary: { lines: { covered, count } } };
}

function llvmReport(...files: ReturnType<typeof llvmFile>[]) {
  return JSON.stringify({ data: [{ files }] });
}

test('SwiftPM reports production lines, including files with no hits', () => {
  const report = llvmReport(
    llvmFile(root + '/src/clock.swift', 6, 8),
    llvmFile(root + '/src/control/untested.swift', 0, 4),
    llvmFile(root + '/tests/clock-tests.swift', 22, 22),
    llvmFile(root + '/.build/DerivedSources/test_anchor.swift', 1, 1),
    llvmFile(root + '/src/product-identity.generated.swift', 4, 4),
    llvmFile(root + '-other/src/clock.swift', 16, 16)
  );
  expect(swiftCoverage(root, 'swiftpm', report)).toEqual({
    coveredLines: 6,
    executableLines: 12,
    files: [
      { path: 'src/clock.swift', coveredLines: 6, executableLines: 8 },
      {
        path: 'src/control/untested.swift',
        coveredLines: 0,
        executableLines: 4,
      },
    ],
  });
});

test('Xcode counts app sources once even when the UI test target compiles shared identifiers', () => {
  const path = root + '/src/accessibility-id.swift';
  const file = { path, coveredLines: 2, executableLines: 3 };
  const report = JSON.stringify({
    targets: [
      {
        name: 'AppleClient.app',
        files: [file, { ...file, path: '/lib/src/module.swift' }],
      },
      { name: 'UITests.xctest', files: [file] },
    ],
  });
  expect(swiftCoverage(root, 'xcode', report)).toEqual({
    coveredLines: 2,
    executableLines: 3,
    files: [{ ...file, path: 'src/accessibility-id.swift' }],
  });
});

test('a mobile Xcode project can use its own app source folder', () => {
  const file = {
    path: 'App/auth-return.swift',
    coveredLines: 1,
    executableLines: 4,
  };
  const files = [file, { ...file, path: 'CapApp-SPM/Sources/Module.swift' }];
  const text = JSON.stringify({
    targets: [
      { name: 'App.app', files },
      { name: 'mobile-ui-tests.xctest', files: [file] },
    ],
  });
  expect(swiftCoverage(root, 'xcode', text, 'App')).toEqual({
    coveredLines: 1,
    executableLines: 4,
    files: [file],
  });
  expect(() => swiftCoverage(root, 'xcode', text, 'Other')).toThrow();
});

test('empty, test-only, impossible and unexecuted coverage are not evidence', () => {
  const src = root + '/src/clock.swift';
  for (const report of [
    '{}',
    llvmReport(),
    llvmReport(llvmFile(root + '/tests/tests.swift', 1, 1)),
    llvmReport(llvmFile(src, 0, 3)),
    llvmReport(llvmFile(src, 7, 6)),
    llvmReport(llvmFile(src, 0.5, 1)),
    llvmReport(llvmFile(src, 1, 2), llvmFile(src, 1, 2)),
  ]) {
    expect(() => swiftCoverage(root, 'swiftpm', report)).toThrow();
  }
  expect(() => swiftCoverage(root, 'xcode', '{"targets":[]}')).toThrow();
});
