import { expect, test } from 'bun:test';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { knownDefectSuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import sql from '@platform/sql-shared/sql';
import { withTampering } from '@product/product-server-harness/tampered-connection';
import { questionsTarget } from '../src/question-target';
import { DOOR_DEFECTS } from './door-defects';
import { QUICK_SEARCH } from './question-defects';

knownDefectSuite(DOOR_DEFECTS, QUICK_SEARCH);

test('the door detects a listed visitor admitted across a host block', async () => {
  const target = questionsTarget({
    parts: withTampering({
      on: 'SELECT f.id AS friend_id FROM spaces AS s',
      instead: <T>() => sql<T>`SELECT NULL AS friend_id`,
    }),
  });
  const { failure } = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 8,
      input: { leaver: null, open: ['ada-tablet'] },
      network: null,
      decisions: null,
      steps: [
        {
          action: 'changesWhatIsShown',
          args: ['ada-tablet', 'mySpaceUsers', 3438],
        },
        {
          action: 'knocks',
          args: ['cleo', [['spaceAdmission', { spaceId: 'space-of-ada' }]]],
        },
      ],
    },
    null
  );
  expect(failure?.invariant).toBe('questions.doors-keep-their-word');
  expect(failure?.message).toContain(
    'a block between the visitor and the host'
  );
}, 120000);
