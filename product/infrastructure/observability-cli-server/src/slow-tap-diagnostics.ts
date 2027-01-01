import { ATTR } from '@platform/observability-shared/attributes';
import type { NarrateSpan } from '@platform/observability-shared/narrate';
import {
  allOf,
  named,
  slowerThan,
} from '@platform/observability-shared/span-filter';
import { safeName, secondsBefore } from './production-diagnostics';

const DAY_SECONDS = 86_400;
const SLOW_TAP_MS = 200;
const TAP_SPANS = [
  'interaction.slow',
  'interaction.timing',
  'main_thread.stall',
] as const;
const KINDS = new Set(['click', 'pointerdown', 'pointerup', 'keydown']);
const SCRIPT = /([a-z0-9_.-]{1,80}\.(?:js|ts|tsx))$/i;
const TARGET = /^(?:screen|component|role|element):[a-z0-9_.-]{1,60}$/i;
const PARTS = {
  inputDelayMs: ATTR.APP_INTERACTION_INPUT_DELAY_MS,
  processingMs: ATTR.APP_INTERACTION_PROCESSING_MS,
  presentationMs: ATTR.APP_INTERACTION_PRESENTATION_MS,
  scriptMs: ATTR.APP_INTERACTION_SCRIPT_MS,
} as const;

export function slowTapQueries(end: number) {
  return TAP_SPANS.map((source) => ({
    source,
    seconds: DAY_SECONDS,
    window: secondsBefore(end, DAY_SECONDS),
    filter: allOf(named(source), slowerThan(SLOW_TAP_MS)),
  }));
}

function summarizeTap(span: NarrateSpan) {
  const kind = span.attributes[ATTR.APP_INTERACTION_TYPE];
  const target = span.attributes[ATTR.APP_INTERACTION_TARGET];
  const script = span.attributes[ATTR.CODE_FILE_PATH];
  const file = typeof script === 'string' ? SCRIPT.exec(script)?.[1] : null;
  const parts = Object.entries(PARTS).flatMap(([label, key]) => {
    const value = span.attributes[key];
    return typeof value === 'number' ? [[label, Math.round(value)]] : [];
  });
  return {
    name: safeName(span.name),
    durationMs: Math.round(span.durationMs),
    ...(typeof kind === 'string' && KINDS.has(kind) ? { kind } : {}),
    ...(typeof target === 'string' && TARGET.test(target) ? { target } : {}),
    ...Object.fromEntries(parts),
    function: safeName(span.attributes[ATTR.CODE_FUNCTION_NAME]),
    script: file ?? null,
  };
}

export function summarizeTaps(spans: readonly NarrateSpan[]) {
  return spans
    .filter(
      (span) =>
        TAP_SPANS.some((name) => name === span.name) &&
        span.durationMs > SLOW_TAP_MS
    )
    .map(summarizeTap);
}
