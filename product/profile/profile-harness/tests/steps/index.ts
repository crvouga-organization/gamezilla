import '@product/test-world-harness/platform';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { PROFILE_SYSTEM } from '../open-profile-harness';
import '@product/account-privacy-harness/privacy.steps';
import '@product/account-privacy-harness/exports.steps';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

const exported = new Bun.Glob('../../src/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...exported].sort()) await import(`./${file}`);

useHarnessWorld({ system: PROFILE_SYSTEM });
