import { expect, test } from 'bun:test';
import { significancePolicy } from '../src/content-policy';

test('live feedback uses the main text color unless it communicates a specific severity', () => {
  for (const urgency of ['event', 'urgent'] as const) {
    expect(significancePolicy(undefined, 'annotation', urgency)).toBe(
      'default'
    );
    expect(significancePolicy('failure', 'annotation', urgency)).toBe(
      'destructive'
    );
  }
  expect(significancePolicy(undefined, 'annotation')).toBeUndefined();
});
