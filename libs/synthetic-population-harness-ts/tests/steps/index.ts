import '@libs/harness-ts/platform';
import '@libs/observatory-actions-harness-ts/user-observatory.steps';
import { useHarnessWorld } from '@libs/harness-ts/spec-world';
import { SYNTHETIC_POPULATION_SYSTEM } from '../open-synthetic-population-harness';

const files = new Bun.Glob('*.steps.ts').scanSync(import.meta.dir);
for (const file of [...files].sort()) await import(`./${file}`);
useHarnessWorld({ system: SYNTHETIC_POPULATION_SYSTEM });
