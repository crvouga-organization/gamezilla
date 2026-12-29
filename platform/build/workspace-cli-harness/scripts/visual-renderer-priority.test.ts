import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { isRecord } from './verify-plan-shape';
import { ROOT } from './verify-workflow-fixture';

function rendererSteps(): readonly Record<string, unknown>[] {
  const action: unknown = Bun.YAML.parse(
    readFileSync(
      join(ROOT, '.github/actions/visual-renderer/action.yml'),
      'utf8'
    )
  );
  const runs = isRecord(action) ? action['runs'] : undefined;
  const steps = isRecord(runs) ? runs['steps'] : undefined;
  return Array.isArray(steps) ? steps.filter(isRecord) : [];
}

// regression: judged-pages-queue-behind-the-machine
test('every step after the renderer lets Chrome put its pages first', () => {
  const steps = rendererSteps();
  const raise = steps.findIndex((step) =>
    String(step['run']).includes('prlimit')
  );
  const start = steps.findIndex(
    (step) => step['name'] === 'Start the renderer once'
  );
  const command = String(present(steps[raise], 'the raising step')['run']);
  const told = Bun.spawnSync(
    ['sh', '-ec', `sudo() { echo "$@"; }\n${command}`],
    {
      stderr: 'inherit',
    }
  );
  expect(told.exitCode).toBe(0);
  expect(told.stdout.toString().trim()).toBe(
    `prlimit --nice=40 --pid ${process.pid}`
  );
  expect(start).toBeGreaterThan(raise);
  expect(String(present(steps[start], 'the first start')['run'])).toContain(
    '"$(ulimit -e)" != 40'
  );
});
