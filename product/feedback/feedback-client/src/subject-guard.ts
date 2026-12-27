import type { BugReportSubject } from '@product/feedback-shared/types';

export type Check = (value: unknown) => boolean;

export function hasFields(
  value: unknown,
  checks: Readonly<Record<string, Check>>
): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null) return false;
  const fields: Readonly<Record<string, unknown>> = { ...value };
  return Object.entries(checks).every(([key, check]) => check(fields[key]));
}

export function isText(value: unknown): value is string {
  return typeof value === 'string';
}

export function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function orNull(check: Check): Check {
  return (value) => value === null || check(value);
}

export function listOf(check: Check): Check {
  return (value) => Array.isArray(value) && value.every((item) => check(item));
}

const isPoint: Check = (value) =>
  hasFields(value, { x: isNumber, y: isNumber });

const isSize: Check = (value) =>
  hasFields(value, { width: isNumber, height: isNumber });

const isBox: Check = (value) =>
  hasFields(value, {
    x: isNumber,
    y: isNumber,
    width: isNumber,
    height: isNumber,
  });

export function isBugReportSubject(value: unknown): value is BugReportSubject {
  return hasFields(value, {
    testIds: listOf(isText),
    component: orNull(isText),
    screen: orNull(isText),
    name: orNull(isText),
    role: orNull(isText),
    box: isBox,
    viewport: isSize,
    pointer: orNull(isPoint),
    selectedText: orNull(isText),
  });
}
