import type { ScenarioTarget } from '@platform/deterministic-scenario-shared/target';
import { questionsTarget } from './question-target';

export const QUESTION_TARGETS: readonly ScenarioTarget[] = [questionsTarget()];
