import { expectedUser } from '@platform/sign-in-inhouse-harness/session-model';
import { reportPrediction } from './sign-in-judge';
import type { Snapshot } from './sign-in-record';
import { accountOn } from './sign-in-record';
import type { SignInWorld } from './sign-in-world';

export function checkPrediction(
  { model, facts, violations }: SignInWorld,
  snapshot: Snapshot
): void {
  const { methods, held, atMs } = snapshot;
  for (const difference of violations) reportPrediction(facts, difference);
  for (const [key, { account, email }] of methods) {
    const expected = model.identities.get(key);
    if (expected === undefined)
      reportPrediction(facts, `unexpected identity ${key}`);
    else if (expected.userId !== account)
      reportPrediction(
        facts,
        `${key} owned by ${account}, model says ${expected.userId}`
      );
    else if (expected.email !== email)
      reportPrediction(
        facts,
        `${key} address ${String(email)}, model says ${String(expected.email)}`
      );
  }
  for (const key of model.identities.keys())
    if (!methods.has(key)) reportPrediction(facts, `missing identity ${key}`);
  for (const id of held.keys()) {
    const actual = accountOn(snapshot, id);
    const expected = expectedUser(model, id, atMs);
    if (actual !== expected)
      reportPrediction(
        facts,
        `${id} signed in as ${String(actual)}, model says ${String(expected)}`
      );
  }
}
