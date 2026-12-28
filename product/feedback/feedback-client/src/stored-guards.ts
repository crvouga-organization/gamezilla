import { isFeedbackCategory } from '@product/feedback-shared/bug-report';
import type {
  BugReportAnnotation,
  BugReportSubmission,
  DebugEvent,
  DebugEventKind,
  Diagnostic,
  FeedbackCategory,
} from '@product/feedback-shared/types';
import {
  type Check,
  hasFields,
  isBugReportSubject,
  isNumber,
  isText,
  listOf,
} from './subject-guard';

export function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

export function optional(check: Check): Check {
  return (value) => value === undefined || check(value);
}

function oneOf(options: readonly unknown[]): Check {
  return (value) => options.includes(value);
}

const EVENT_KINDS: readonly DebugEventKind[] = [
  'navigation',
  'choice',
  'trouble',
  'connection',
];

export function isDebugEvent(value: unknown): value is DebugEvent {
  return hasFields(value, {
    at: isText,
    kind: oneOf(EVENT_KINDS),
    text: isText,
  });
}

export function isDebugEventList(
  value: unknown
): value is readonly DebugEvent[] {
  return listOf(isDebugEvent)(value);
}

function isDiagnostic(value: unknown): value is Diagnostic {
  if (!hasFields(value, { name: isText })) return false;
  return (
    value['status'] === 'available' ||
    (value['status'] === 'unavailable' && isText(value['reason']))
  );
}

export function isBugReportAnnotation(
  value: unknown
): value is BugReportAnnotation {
  return hasFields(value, {
    index: isNumber,
    subject: isBugReportSubject,
    note: optional(isText),
  });
}

export function isStoredCategory(value: unknown): value is FeedbackCategory {
  return isFeedbackCategory(value);
}

export function isBugReportSubmission(
  value: unknown
): value is BugReportSubmission {
  return hasFields(value, {
    schema: (text) => text === 'bug-report/v1',
    id: isText,
    reporterId: isText,
    description: isText,
    createdAt: isText,
    debugInfo: (info) =>
      hasFields(info, {
        events: listOf(isDebugEvent),
        details: listOf(isDiagnostic),
      }),
    subject: optional(isBugReportSubject),
    category: optional(isStoredCategory),
    annotations: optional(listOf(isBugReportAnnotation)),
  });
}

export function isKeptAttachmentList(
  value: unknown
): value is readonly { readonly name: string; readonly contentType: string }[] {
  return listOf((item) =>
    hasFields(item, { name: isText, contentType: isText })
  )(value);
}
