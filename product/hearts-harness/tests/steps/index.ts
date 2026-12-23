import '@product/app-harness/platform';
import { useHarnessWorld } from '@product/app-harness/spec-world';
import { HEARTS_SYSTEM } from '../open-hearts-harness';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

useHarnessWorld({ system: HEARTS_SYSTEM });
