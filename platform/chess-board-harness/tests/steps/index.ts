import type { BoardScript } from '@platform/chess-board-harness/board-world';
import { scriptLifecycle } from '@platform/deterministic-scenario-shared/script-lifecycle';
import '@platform/chess-board-client/testing/styles';
import { openBoard } from '@platform/chess-board-harness/chess-board';
import { setWorld } from '@platform/gherkin-shared/registry';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

setWorld<BoardScript>(scriptLifecycle(() => openBoard()));
