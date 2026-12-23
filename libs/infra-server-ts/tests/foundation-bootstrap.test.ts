import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GLOBAL } from '@libs/infra-shared-ts/global';
import { repositoryPolicyRetirementDenials } from '@libs/infra-shared-ts/repository-policy';
import { RETIRED_PROVIDERS } from '@libs/infra-shared-ts/retired-provider-state';
import {
  movedSources,
  RETIREMENT_FILE,
} from '@libs/infra-shared-ts/retirement';

const FOUNDATION = join(
  import.meta.dirname,
  '../../infra-shared-ts/tofu/stacks/foundation/terraform.tf'
);
const DATABASE = join(
  import.meta.dirname,
  '../../infra-shared-ts/tofu/modules/database/main.tf'
);
const IMPORTS = join(
  import.meta.dirname,
  '../../infra-shared-ts/tofu/stacks/foundation/imports.tf'
);
const BOOTSTRAP = join(
  import.meta.dirname,
  '../../infra-shared-ts/tofu/stacks/bootstrap/main.tf'
);
const HEALTH_WORKFLOW = join(
  import.meta.dirname,
  '../../../.github/workflows/health.yml'
);
const FOUNDATION_MAIN = join(
  import.meta.dirname,
  '../../infra-shared-ts/tofu/stacks/foundation/main.tf'
);

describe('foundation bootstrap', () => {
  // regression: foundation-provider-bootstrap-cycle
  test('a first plan never connects through the Postgres role it is creating', () => {
    const foundation = readFileSync(FOUNDATION, 'utf8');
    const database = readFileSync(DATABASE, 'utf8');

    expect(foundation).not.toContain('provider "postgresql"');
    expect(foundation).not.toContain('cyrilgdn/postgresql');
    expect(database).not.toContain('postgresql_extension');
    expect(database).not.toContain('output "connection"');
  });

  // regression: neki-role-drop-blocks-postgres
  test('postgres is a new database and the Neki addresses are forgotten', () => {
    const main = readFileSync(FOUNDATION_MAIN, 'utf8');
    const imports = readFileSync(IMPORTS, 'utf8');
    const addresses = [
      'module.database.planetscale_neki_branch.production',
      'module.database.planetscale_neki_branch.standard',
      'module.database.planetscale_neki_role.migrate',
      'module.database.planetscale_neki_role.app',
      'module.database.planetscale_neki_role.obs_read',
    ];

    expect(main).toContain('database_name   = module.names.database');
    const forgotten = imports
      .split('removed {')
      .slice(1)
      .filter((block) => block.includes('planetscale_neki_'));
    expect(forgotten).toHaveLength(addresses.length);
    for (const address of addresses) {
      const block = forgotten.find((entry) =>
        entry.includes(`from = ${address}\n`)
      );
      expect(block).toBeDefined();
      expect(block).toContain('destroy = false');
      expect(block).not.toContain('[');
    }
  });
});

describe('foundation bootstrap: regions and clouds', () => {
  // regression: neki-aws-region-name-is-not-region-slug
  test('uses the PlanetScale region slug, not the cloud region name', () => {
    expect(GLOBAL.planetscale.region).toBe('us-east');
  });

  test('no stack declares AWS or a retired provider', () => {
    const stacks = join(dirname(BOOTSTRAP), '..');
    for (const stack of readdirSync(stacks))
      for (const file of readdirSync(join(stacks, stack)).filter((name) =>
        /\.tf$|\.lock\.hcl$/.test(name)
      )) {
        const source = readFileSync(join(stacks, stack, file), 'utf8');
        expect(source).not.toMatch(
          /hashicorp\/aws|module\.aws_ci|aws-ci-identity/
        );
        for (const provider of RETIRED_PROVIDERS)
          expect(source).not.toContain(
            provider.replace('registry.opentofu.org/', '')
          );
      }
    expect(readFileSync(HEALTH_WORKFLOW, 'utf8')).not.toContain('AWS_');
  });
});

test("bootstrap's retirements stay inside the Repository policy job's GitHub-only graph", () => {
  const dir = dirname(BOOTSTRAP);
  const sources = readdirSync(dir)
    .filter((file) => RETIREMENT_FILE.test(file))
    .map((file) => readFileSync(join(dir, file), 'utf8'));
  expect(repositoryPolicyRetirementDenials(movedSources(sources))).toEqual([]);
});
