import '@product/app-harness/platform';
import { useHarnessWorld } from '@product/app-harness/spec-world';
import { QUORIDOR_SYSTEM } from '../open-quoridor-harness';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);
useHarnessWorld({ system: QUORIDOR_SYSTEM });
