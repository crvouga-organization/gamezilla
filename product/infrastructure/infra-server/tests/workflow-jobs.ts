import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import {
  dict,
  either,
  type Infer,
  isJsonRecord,
  list,
  optional,
  parseShape,
  shape,
  text,
} from '@product/infra-server/wire-shape';

const workflowStep = shape({
  name: optional(text),
  uses: optional(text),
  run: optional(text),
  env: optional(isJsonRecord),
  with: optional(isJsonRecord),
});

const workflowJob = shape({
  name: optional(text),
  needs: optional(either(text, list(text))),
  if: optional(text),
  concurrency: optional(either(text, isJsonRecord)),
  outputs: optional(isJsonRecord),
  env: optional(isJsonRecord),
  steps: list(workflowStep),
});

const workflowFile = shape({ jobs: dict(workflowJob) });

export type WorkflowJob = Infer<typeof workflowJob>;

export function workflowJobs(
  fileName: string
): Readonly<Record<string, WorkflowJob>> {
  const source = readFileSync(
    join(findWorkspaceRoot(import.meta.dir), '.github/workflows', fileName),
    'utf8'
  );
  return parseShape(workflowFile, Bun.YAML.parse(source), fileName).jobs;
}
