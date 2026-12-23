import { scriptLifecycle } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import { openFeedback } from '@pkgs/feedback-harness-ts/feedback-target';
import { setWorld } from '@pkgs/gherkin-shared-ts/registry';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

setWorld(scriptLifecycle(({ testId }) => openFeedback(testId)));
