import type { BoardScript } from '@pkgs/chess-board-root-harness-ts/board-world';
import { stepsFor } from '@pkgs/gherkin-shared-ts/registry';

export const { Given, When, Then } = stepsFor<BoardScript>();
