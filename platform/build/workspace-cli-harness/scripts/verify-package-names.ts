#!/usr/bin/env bun
// @io-wall-ok filesystem process

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LICENSE_FILE, packageLicenseViolations } from './package-licensing';
import { workspaceLayoutViolations } from './workspace-layout';
import { repositoryWorkspace } from './workspace-model';

const ROOT = join(import.meta.dirname, '../../../..');

const model = repositoryWorkspace();
const packages = model.packages.map(({ raw, dir }) => ({ ...raw, dir }));
const violations = workspaceLayoutViolations(model);
if (violations.length > 0) {
  console.error(
    `package names (platform/build/workspace-cli-harness/scripts/package-names.ts):\n  ${violations.join('\n  ')}`
  );
  process.exit(1);
}
process.stdout.write(
  `package names: ${packages.length} packages follow the convention\n`
);

const licenseFiles = packages.flatMap((pkg) =>
  readdirSync(join(ROOT, pkg.dir))
    .filter((file) => LICENSE_FILE.test(file))
    .map((file) => `${pkg.dir}/${file}`)
);
const licensing = packageLicenseViolations(packages, licenseFiles);
if (licensing.length > 0) {
  console.error(
    `package licensing (LICENSE: proprietary, all rights reserved):\n  ${licensing.join('\n  ')}`
  );
  process.exit(1);
}
process.stdout.write(
  `package licensing: ${packages.length} packages are private and unlicensed\n`
);
