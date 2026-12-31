import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GLOBAL } from '@product/infra-shared/global';
import { repositoryPolicyRetirementDenials } from '@product/infra-shared/repository-policy';
import {
  movedSources,
  RETIREMENT_FILE,
} from '@product/infra-shared/retirement';

const FOUNDATION = join(
  import.meta.dirname,
  '../../infra-shared/tofu/stacks/foundation/terraform.tf'
);
const DATABASE = join(
  import.meta.dirname,
  '../../infra-shared/tofu/modules/database/main.tf'
);
const IMPORTS = join(
  import.meta.dirname,
  '../../infra-shared/tofu/stacks/foundation/imports.tf'
);
const BOOTSTRAP = join(
  import.meta.dirname,
  '../../infra-shared/tofu/stacks/bootstrap/main.tf'
);
const HEALTH_WORKFLOW = join(
  import.meta.dirname,
  '../../../../.github/workflows/verify-health.yml'
);
const FOUNDATION_MAIN = join(
  import.meta.dirname,
  '../../infra-shared/tofu/stacks/foundation/main.tf'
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

test('delivery and runtime cut over after grants, with an isolated main-only index role', () => {
  const database = readFileSync(DATABASE, 'utf8');
  const main = readFileSync(FOUNDATION_MAIN, 'utf8');
  const workflow = readFileSync(
    join(dirname(HEALTH_WORKFLOW), 'deploy-database-indexes.yml'),
    'utf8'
  );
  for (const role of ['delivery', 'runtime']) {
    const block = database
      .split('resource "planetscale_postgres_branch_role" "' + role + '" {')[1]
      ?.split('\n}')[0];
    expect(block).toMatch(/inherited_roles\s*=\s*\[\]/);
  }
  const hyperdrive = database
    .split('resource "cloudflare_hyperdrive_config"')[1]
    ?.split('\n}')[0];
  const url = database.split('output "database_url"')[1]?.split('\n}')[0];
  expect(hyperdrive).toContain('branch_role.runtime.username');
  expect(url).toContain('local.delivery_url');
  for (const block of [hyperdrive, url])
    expect(block).toMatch(
      /depends_on\s*=\s*\[terraform_data\.delivery_grants\]/
    );
  expect(main).toContain('DATABASE_MAINTENANCE_URL');
  expect(main).toContain('branch_pattern = "main"');
  expect(workflow).toContain('name: database-maintenance');
  expect(workflow).toContain('secrets.DATABASE_MAINTENANCE_URL');
  expect(workflow).not.toContain('secrets.DATABASE_URL');
});
