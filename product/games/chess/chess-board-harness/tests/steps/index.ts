import { scriptLifecycle } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { BoardScript } from '@product/chess-board-harness/board-world';
import '@product/chess-board-client/testing/styles';
import { setWorld } from '@platform/gherkin-shared/registry';
import { openBoard } from '@product/chess-board-harness/chess-board';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

setWorld<BoardScript>(scriptLifecycle(() => openBoard()));
