import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import fc from 'fast-check';
import { packageLicenseViolations } from './package-licensing';

test('a private package with no license, or UNLICENSED, is clean', () => {
  expect(
    packageLicenseViolations(
      [
        { dir: 'platform/a', private: true },
        { dir: 'platform/b', private: true, license: 'UNLICENSED' },
      ],
      ['platform/a/README.md', 'platform/a/NOTICE.md', 'platform/a/licenses.ts']
    )
  ).toEqual([]);
});

// regression: first-party-mit-grant
test('a first-party MIT license file or license field is refused', () => {
  expect(
    packageLicenseViolations(
      [{ dir: 'platform/ui-quality-check-server', private: true }],
      ['platform/ui-quality-check-server/LICENSE']
    )
  ).toHaveLength(1);
  expect(
    packageLicenseViolations(
      [{ dir: 'platform/a', private: true, license: 'MIT' }],
      []
    )
  ).toHaveLength(1);
});

test('a package that could be published is refused', () => {
  for (const flag of [undefined, false, 'true'])
    expect(
      packageLicenseViolations([{ dir: 'platform/a', private: flag }], [])
    ).toHaveLength(1);
});

test('every license-file spelling is caught, whatever its case or extension', () => {
  assertProperty(
    'package-license-files',
    fc.property(
      fc.constantFrom('LICENSE', 'License', 'licence', 'COPYING', 'UNLICENSE'),
      fc.constantFrom('', '.md', '.txt', '.MIT'),
      (base, extension) => {
        expect(
          packageLicenseViolations([], [`product/x/${base}${extension}`])
        ).toHaveLength(1);
      }
    )
  );
});
