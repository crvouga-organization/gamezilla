import '@product/test-world-harness/platform';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { CONNECT_FOUR_SYSTEM } from '../open-connect-four-harness';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

useHarnessWorld({ system: CONNECT_FOUR_SYSTEM });
