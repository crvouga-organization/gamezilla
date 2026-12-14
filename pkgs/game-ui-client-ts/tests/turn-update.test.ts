import { expect, test } from 'bun:test';
import { turnPlan } from '../src/game-turn-pill/index';

const flags = [false, true] as const;
const actors = ['none', 'viewer', 'opponent'] as const;
const contexts = ['play', 'overview', 'real-time', 'already-reported'] as const;

const descriptions = flags.flatMap((hasDescription) =>
  flags.map((pending) => ({ hasDescription, pending }))
);
const situations = flags.flatMap((ready) =>
  flags.flatMap((routine) =>
    descriptions.map((description) => ({ ready, routine, ...description }))
  )
);
test.each(contexts)(
  'only redundant updates stay out of the visible %s announcement',
  (context) => {
    for (const actor of actors)
      for (const { ready, routine, hasDescription, pending } of situations) {
        const plan = turnPlan({
          event: 'session',
          actor,
          context,
          ready,
          routine,
          hasDescription,
          pending,
        });
        const duplicate = context === 'real-time' && routine && !ready;
        const visible =
          context !== 'already-reported' &&
          (pending || (hasDescription && !duplicate));
        expect(plan.spokenOnly).toBe(!visible);
        expect(plan.tone).toBe(ready ? 'success' : 'neutral');
        expect(plan.emphasis === 'yours').toBe(actor === 'viewer');
      }
  }
);

test.each(actors)(
  'a required answer takes precedence over the next actor %s',
  (actor) => {
    for (const lowTime of flags)
      for (const won of flags)
        for (const answerRequired of flags) {
          const plan = turnPlan({
            event: 'match',
            actor,
            answerRequired,
            lowTime,
            won,
          });
          expect(plan.spokenOnly).toBe(false);
          expect(plan.emphasis === 'yours').toBe(
            answerRequired || actor === 'viewer'
          );
          expect(plan.tone === 'warning').toBe(lowTime);
          expect(plan.tone === 'success').toBe(won && !lowTime);
        }
  }
);

test('draw responses and earlier positions require attention', () => {
  for (const active of flags) {
    expect(
      turnPlan({ event: 'offer', answerRequired: active }).emphasis === 'yours'
    ).toBe(active);
    expect(
      turnPlan({ event: 'review', historical: active }).tone === 'warning'
    ).toBe(active);
  }
});
