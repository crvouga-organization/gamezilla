import '@libs/harness-ts/platform';
import { useHarnessWorld } from '@libs/harness-ts/spec-world';
import { PONG_SYSTEM } from '../open-pong-harness';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);
useHarnessWorld({ system: PONG_SYSTEM });
