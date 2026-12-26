import { expect, test } from 'bun:test';
import { installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import {
  attemptSummary,
  summarizeHistory,
} from '@product/game-puzzle-client/attempt-summary';
import entry from '@product/game-puzzle-client/attempt-summary.actor';
import { useAttemptSummaries } from '@product/game-puzzle-client/use-attempt-summaries';
import { decodeAttemptHistory } from '@product/game-puzzle-shared/attempt-types';
import { waitFor } from '@solidjs/testing-library';
import { createRoot, createSignal, flush } from 'solid-js';

function position(id: string) {
  return {
    id,
    attempt_id: 'attempt',
    owner_id: 'me',
    parent_id: null,
    deleted_at: null,
    conflicted: false,
    history: JSON.stringify({
      entries: Array.from({ length: 1000 }, (_, i) => ({
        action: i ? 'move' : null,
        state: id + i,
      })),
      cursor: 834,
      hintsUsed: 3,
    }),
  };
}
function library() {
  return createRoot((dispose) => {
    const [open, setOpen] = createSignal(false, { ownedWrite: true });
    const [source, replace] = createSignal([position('a')], {
      ownedWrite: true,
    });
    return {
      dispose,
      source,
      replace,
      setOpen,
      ...useAttemptSummaries(source, () => !open()),
    };
  });
}

test('library summaries validate the complete history and use the cursor even after undo', () => {
  const row = position('a');
  expect(decodeAttemptHistory(summarizeHistory(row.history))).toEqual({
    entries: [{ action: null, state: 'a834' }],
    cursor: 0,
    hintsUsed: 3,
  });
  expect(summarizeHistory(row.history.replace('"move"', 'null'))).toBe('');
  expect(summarizeHistory('malformed')).toBe('');
  expect(
    attemptSummary.input(Array.from({ length: 17 }, () => row.history))
  ).toBe(false);
});

test('summaries reuse validated rows, and opening a saved board restores the full history', async () => {
  let opens = 0;
  const remove = installActorHost((name) => {
    if (name !== attemptSummary.name) return null;
    const [client, worker] = localPorts();
    entry(worker);
    opens++;
    return client;
  });
  const view = library();
  try {
    flush();
    expect(view.loading()).toBe(true);
    await waitFor(() => {
      flush();
      expect(view.loading()).toBe(false);
    });
    const head = view.rows()[0];
    expect(head?.history.length).toBeLessThan(150);
    expect(head?.history).toContain('a834');
    view.replace([...view.source()]);
    flush();
    expect(view.rows()[0]).toBe(head);
    expect(opens).toBe(1);
    view.setOpen(true);
    flush();
    expect(view.rows()).toBe(view.source());
    expect(view.rows()[0]?.history).toContain('a999');
  } finally {
    view.dispose();
    remove();
  }
});

test('a stale response cannot replace a different position or an opened history', async () => {
  const delayed: (() => void)[] = [];
  const remove = installActorHost(() => {
    const [client, worker] = localPorts((deliver) => delayed.push(deliver));
    entry(worker);
    return client;
  });
  const view = library();
  try {
    flush();
    expect(view.loading()).toBe(true);
    view.replace([position('other')]);
    flush();
    view.setOpen(true);
    flush();
    for (const deliver of delayed) deliver();
    await Promise.resolve();
    flush();
    expect(view.loading()).toBe(false);
    expect(view.rows()[0]?.history).toContain('other999');
  } finally {
    view.dispose();
    remove();
  }
});

test('an unavailable actor preserves the original rows for local validation', async () => {
  const remove = installActorHost(() => ({
    close() {},
    listen() {},
    post() {
      throw new Error('unavailable');
    },
  }));
  const view = library();
  try {
    flush();
    await waitFor(() => {
      flush();
      expect(view.loading()).toBe(false);
    });
    expect(view.rows()[0]).toBe(view.source()[0]);
  } finally {
    view.dispose();
    remove();
  }
});
