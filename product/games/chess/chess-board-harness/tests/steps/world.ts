import { stepsFor } from '@platform/gherkin-shared/registry';
import type { BoardScript } from '@product/chess-board-harness/board-world';

export const { Given, When, Then } = stepsFor<BoardScript>();
