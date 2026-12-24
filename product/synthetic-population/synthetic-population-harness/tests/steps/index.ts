import '@product/test-world-harness/platform';
import '@product/observatory-actions-harness/user-observatory.steps';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { SYNTHETIC_POPULATION_SYSTEM } from '../open-synthetic-population-harness';

const files = new Bun.Glob('*.steps.ts').scanSync(import.meta.dir);
for (const file of [...files].sort()) await import(`./${file}`);
useHarnessWorld({ system: SYNTHETIC_POPULATION_SYSTEM });
