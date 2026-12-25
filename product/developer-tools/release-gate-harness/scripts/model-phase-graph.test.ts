import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  jsonField,
  jsonRecordField,
} from '@platform/workspace-cli-harness/json-fields';
import { packageDirs, readManifest } from './spec-manifests';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

// regression: split-model-phases-missing-gate
// regression: game-session-induction-task-exceeds-capacity
test('every split model gates all its phases through the selected parent task', () => {
  for (const dir of packageDirs()) {
    const { name, phaseParts } = readManifest(dir);
    if (phaseParts === undefined) continue;
    const config: unknown = JSON.parse(
      readFileSync(join(REPO_ROOT, dir, 'turbo.json'), 'utf8')
    );
    const tasks = jsonRecordField(config, 'tasks');
    for (const [part, count] of Object.entries(phaseParts)) {
      const parent = `verify:models:${part}`;
      const task = jsonRecordField(tasks, parent);
      expect(jsonField(task, 'dependsOn'), `${name ?? dir}#${parent}`).toEqual(
        Array.from({ length: count }, (_, index) => `${parent}:${index}`)
      );
      expect(jsonField(task, 'cache')).toBe(false);
    }
  }
});
