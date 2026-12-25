import '@product/test-world-harness/platform';
import '@product/observatory-actions-harness/user-observatory.steps';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { OBSERVATORY_SYSTEM } from '../open-observatory-harness';

const files = new Bun.Glob('*.steps.ts').scanSync(import.meta.dir);
for (const file of [...files].sort()) await import(`./${file}`);
useHarnessWorld({ system: OBSERVATORY_SYSTEM });
