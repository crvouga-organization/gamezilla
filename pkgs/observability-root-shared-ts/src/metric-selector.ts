import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { MetricAttributes, MetricPoint } from './otlp-metric-points';

export type MetricMatcher = {
  readonly key: string;
  readonly op: 'is' | 'not';
  readonly values: readonly string[];
};

export type MetricSelector = {
  readonly name: string;
  readonly where: readonly MetricMatcher[];
};

export type TimeWindow = {
  readonly fromMs: number;
  readonly toMs: number;
};

export function is(key: string, ...values: string[]): MetricMatcher {
  assert.ok(values.length > 0, `matcher ${key} needs at least one value`);
  return { key, op: 'is', values };
}

export function not(key: string, ...values: string[]): MetricMatcher {
  assert.ok(values.length > 0, `matcher ${key} needs at least one value`);
  return { key, op: 'not', values };
}

export function windowEnding(toMs: number, durationMs: number): TimeWindow {
  assert.ok(durationMs > 0, 'window duration must be positive');
  return { fromMs: toMs - durationMs, toMs };
}

function matches(
  attributes: MetricAttributes,
  matcher: MetricMatcher
): boolean {
  const value = attributes[matcher.key] ?? '';
  const hit = matcher.values.includes(value);
  return matcher.op === 'is' ? hit : !hit;
}

export function selects(point: MetricPoint, selector: MetricSelector): boolean {
  return (
    point.name === selector.name &&
    selector.where.every((matcher) => matches(point.attributes, matcher))
  );
}
