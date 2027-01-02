import type { ListedScenario } from '@platform/exploratory-testing-shared/exploratory-suite';
import { createRng } from '@platform/test-runtime-shared/rng';
import { MODERATOR } from '@product/command-contents-harness/people';
import { PRODUCTION_PARTS } from '@product/product-server-harness/stage';
import { QUESTIONS, recipeOf } from '../src/questions';

const STATEMENTS = [1, 2, 3] as const;

const RULES_IN_FORCE = {
  accountId: null,
  change: { rules: { 'puzzle.hint.use': { value: 8 } } },
  expectedRevision: 0,
  reason: 'Restore settings',
};

const { queries } = PRODUCTION_PARTS.app;

const needsPermission = (name: string): boolean => {
  const query = queries[name];
  return query !== undefined && 'authorize' in query;
};

/** Every question that needs a permission, while one early statement fails. */
export function troubledPermissions(): readonly ListedScenario[] {
  return [...QUESTIONS.values()]
    .filter(
      ({ name, takesArguments }) => takesArguments && needsPermission(name)
    )
    .flatMap((question) => {
      const recipe = recipeOf(question, createRng(question.name));
      return STATEMENTS.map((at) => ({
        input: { leaver: null, open: [] },
        steps: [
          { action: 'publishAccessRules', args: [MODERATOR, RULES_IN_FORCE] },
          { action: 'nextQuestionTakesTooLong', args: [at] },
          { action: 'asks', args: [MODERATOR, question.name, recipe] },
        ],
      }));
    });
}
