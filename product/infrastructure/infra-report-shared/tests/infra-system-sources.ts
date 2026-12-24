import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import type { DeliveryWorkflow } from '@product/infra-shared/infra-delivery';
import { deliveryOf, scriptsOf } from '@product/infra-shared/infra-delivery';
import type { InfraModel } from '@product/infra-shared/infra-model-types';
import type { WorkerApp } from '@product/infra-shared/infra-worker-app';
import { workerAppOf } from '@product/infra-shared/infra-worker-app';
import type { SystemOverview } from '../src/infra-system';
import { systemOverview } from '../src/infra-system';

const ROOT = findWorkspaceRoot(import.meta.dirname);
export const WORKFLOW_DIR = join(ROOT, '.github/workflows');
export const WRANGLER = 'apps/stack/wrangler.toml';

export const WORKFLOW_TEXTS: ReadonlyMap<string, string> = new Map(
  readdirSync(WORKFLOW_DIR)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => [name, readFileSync(join(WORKFLOW_DIR, name), 'utf8')])
);

export const INFRA_SCRIPTS: Readonly<Record<string, string>> = scriptsOf(
  JSON.parse(
    readFileSync(
      join(ROOT, 'product/infrastructure/infra-server/package.json'),
      'utf8'
    )
  )
);

export const WRANGLER_DOC: unknown = Bun.TOML.parse(
  readFileSync(join(ROOT, WRANGLER), 'utf8')
);

export const WORKFLOWS: readonly DeliveryWorkflow[] = deliveryOf(
  [...WORKFLOW_TEXTS].map(([file, text]) => ({
    file,
    doc: Bun.YAML.parse(text),
  })),
  INFRA_SCRIPTS
);

export const APP: WorkerApp = workerAppOf(WRANGLER, WRANGLER_DOC);

export function systemOf(model: InfraModel): SystemOverview {
  return systemOverview(model, WORKFLOWS, APP);
}
