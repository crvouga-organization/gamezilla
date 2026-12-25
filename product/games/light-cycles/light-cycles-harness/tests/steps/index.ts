import '@libs/harness-ts/platform';
import { useHarnessWorld } from '@libs/harness-ts/spec-world';
import { LIGHT_CYCLES_SYSTEM } from '../open-light-cycles-harness';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);
useHarnessWorld({ system: LIGHT_CYCLES_SYSTEM });
