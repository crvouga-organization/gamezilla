import type { BoardScript } from '@product/chess-board-harness/board-world';
import { stepsFor } from '@platform/gherkin-shared/registry';

export const { Given, When, Then } = stepsFor<BoardScript>();
