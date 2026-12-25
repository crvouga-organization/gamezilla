import type { Clock } from '@platform/clock-shared/types';
import type { DebugEvent, DebugEventKind } from './types';

export const DEBUG_WINDOW_MS = 5 * 60_000;
export const MAX_BUFFERED_EVENTS = 300;
export const MAX_EVENT_TEXT = 200;
const MAX_TROUBLE_TEXT = 4000;

export type DebugBuffer = {
  readonly record: (kind: DebugEventKind, text: string) => void;
  readonly restore: (events: readonly DebugEvent[]) => void;
  readonly snapshot: () => readonly DebugEvent[];
};

const COALESCE_WINDOW_MS = 10_000;

type BufferedEvent = {
  at: number;
  readonly kind: DebugEventKind;
  readonly baseText: string;
  count: number;
};

function formattedText(event: BufferedEvent): string {
  if (event.count <= 1) return event.baseText;
  const suffix = ` (×${event.count})`;
  const limit = event.kind === 'trouble' ? MAX_TROUBLE_TEXT : MAX_EVENT_TEXT;
  return `${event.baseText.slice(0, Math.max(0, limit - suffix.length))}${suffix}`;
}

export function createDebugBuffer(options: {
  readonly clock: Clock;
}): DebugBuffer {
  let events: BufferedEvent[] = [];
  let first = 0;
  const ordered = () =>
    first === 0 ? events : [...events.slice(first), ...events.slice(0, first)];
  const prune = (items: BufferedEvent[]) => {
    const oldest = options.clock.now() - DEBUG_WINDOW_MS;
    events = items
      .filter((event) => event.at >= oldest)
      .slice(-MAX_BUFFERED_EVENTS);
    first = 0;
  };
  return {
    record(kind, text) {
      const now = options.clock.now();
      const oldest = events[first];
      if (oldest && oldest.at < now - DEBUG_WINDOW_MS) prune(ordered());
      const baseText = text.slice(
        0,
        kind === 'trouble' ? MAX_TROUBLE_TEXT : MAX_EVENT_TEXT
      );
      const last = events.at(first - 1);
      if (
        kind === 'trouble' &&
        last?.kind === 'trouble' &&
        last.baseText === baseText &&
        now - last.at <= COALESCE_WINDOW_MS
      ) {
        last.at = now;
        last.count += 1;
        return;
      }
      const event = { at: now, kind, baseText, count: 1 };
      if (events.length < MAX_BUFFERED_EVENTS) events.push(event);
      else {
        events[first] = event;
        first = (first + 1) % MAX_BUFFERED_EVENTS;
      }
    },
    restore(kept) {
      const known: BufferedEvent[] = kept.flatMap((event) => {
        const at = Date.parse(event.at);
        return Number.isNaN(at)
          ? []
          : [{ at, kind: event.kind, baseText: event.text, count: 1 }];
      });
      prune([...known, ...ordered()].sort((a, b) => a.at - b.at));
    },
    snapshot() {
      prune(ordered());
      return events.map((event) => ({
        at: new Date(event.at).toISOString(),
        kind: event.kind,
        text: formattedText(event),
      }));
    },
  };
}
