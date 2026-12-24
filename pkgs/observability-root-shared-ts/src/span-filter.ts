import type { SpanFilter } from './indexed';

export type { SpanFilter };

export function named(name: string): SpanFilter {
  return (span) => span.name === name;
}

export const failed: SpanFilter = (span) => span.status === 'error';

export function slowerThan(ms: number): SpanFilter {
  return (span) => span.durationMs > ms;
}

export function attributeIs(key: string, value: string | number): SpanFilter {
  return (span) => {
    const found = span.attributes[key];
    return found !== undefined && String(found) === String(value);
  };
}

export function attributeMatches(key: string, pattern: RegExp): SpanFilter {
  return (span) => {
    const value = span.attributes[key];
    return typeof value === 'string' && pattern.test(value);
  };
}

export function attributeMissing(key: string): SpanFilter {
  return (span) => {
    const value = span.attributes[key];
    return value === undefined || value === '';
  };
}

export function allOf(...filters: readonly SpanFilter[]): SpanFilter {
  return (span) => filters.every((filter) => filter(span));
}
