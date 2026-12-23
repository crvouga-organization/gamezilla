import { scriptLifecycle } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { openFeedback } from '@platform/feedback-harness/feedback-target';
import { setWorld } from '@platform/gherkin-shared/registry';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

setWorld(scriptLifecycle(({ testId }) => openFeedback(testId)));
