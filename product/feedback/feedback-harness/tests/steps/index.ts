import { scriptLifecycle } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { setWorld } from '@platform/gherkin-shared/registry';
import { openFeedback } from '@product/feedback-harness/feedback-target';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

setWorld(scriptLifecycle(({ testId }) => openFeedback(testId)));
