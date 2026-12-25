import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { readUtf8 } from '@pkgs/object-store-root-shared-ts/helpers';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { IndexedTraceStore, wholeLoad } from './indexed';
import type { NarrateSpan } from './narrate';
import { spansFromDocument } from './normalize';
import { spanOrder } from './span-index';

type ParsedJson = { readonly document: unknown };

function parseJson(text: string): ParsedJson | undefined {
  try {
    return { document: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

function spansOfJson(text: string): readonly NarrateSpan[] {
  const parsed = parseJson(text);
  return parsed === undefined ? [] : spansFromDocument(parsed.document);
}

export function* spansOfText(text: string): Generator<NarrateSpan> {
  const whole = spansOfJson(text);
  if (whole.length > 0) {
    yield* whole;
    return;
  }
  let previous: string | undefined;
  for (const line of text.split('\n')) {
    if (line === previous) continue;
    previous = line;
    if (line.trim() === '') continue;
    yield* spansOfJson(line);
  }
}

export function uniqueSpans(spans: Iterable<NarrateSpan>): NarrateSpan[] {
  const unique = new Map<string, NarrateSpan>();
  for (const span of spans) unique.set(`${span.traceId}:${span.spanId}`, span);
  return [...unique.values()].sort(spanOrder);
}

async function loadAll(store: ObjectStore): Promise<readonly NarrateSpan[]> {
  const keys = (await store.listKeys()).filter(
    (key) => key.endsWith('.ndjson') || key.endsWith('.json')
  );
  const spans: NarrateSpan[] = [];
  for (const key of keys) {
    const text = await readUtf8(store, key);
    if (text !== null) spans.push(...spansOfText(text));
  }
  return uniqueSpans(spans);
}

export class NdjsonTraceStore extends IndexedTraceStore {
  constructor(store: ObjectStore, source = 'ndjson') {
    assert.defined(store, 'NdjsonTraceStore requires an ObjectStore');
    assert.nonEmptyString(source, 'NdjsonTraceStore source must be non-empty');
    let loaded: Promise<readonly NarrateSpan[]> | undefined;
    super(source, async () => {
      loaded ??= loadAll(store);
      return wholeLoad(await loaded);
    });
  }
}
