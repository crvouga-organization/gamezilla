import '@libs/harness-ts/platform';
import '@libs/observatory-actions-harness-ts/user-observatory.steps';
import { useHarnessWorld } from '@libs/harness-ts/spec-world';
import { OBSERVATORY_SYSTEM } from '../open-observatory-harness';

const files = new Bun.Glob('*.steps.ts').scanSync(import.meta.dir);
for (const file of [...files].sort()) await import(`./${file}`);
useHarnessWorld({ system: OBSERVATORY_SYSTEM });
