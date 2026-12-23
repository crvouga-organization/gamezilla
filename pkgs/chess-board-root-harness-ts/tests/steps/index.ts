import type { BoardScript } from '@pkgs/chess-board-root-harness-ts/board-world';
import { scriptLifecycle } from '@pkgs/deterministic-scenario-shared-ts/script-lifecycle';
import '@pkgs/chess-board-root-client-ts/testing/styles';
import { openBoard } from '@pkgs/chess-board-root-harness-ts/chess-board';
import { setWorld } from '@pkgs/gherkin-shared-ts/registry';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

setWorld<BoardScript>(scriptLifecycle(() => openBoard()));
