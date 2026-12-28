import { expect } from 'bun:test';
import { syncCommands } from '@platform/sync-engine-harness/device-actions';
import { pendingNote } from '@platform/sync-engine-harness/mutations';
import { liveNote } from '@platform/sync-engine-harness/reads';
import {
  lastMutationFailures,
  lastMutationId,
  lastMutationOk,
  lastMutationSettled,
  outcome,
} from '@platform/sync-engine-harness/sync-observations';
import { SETTLE_MS } from './note-writes';
import type { SyncWorld } from './world';
import { app, ensureDevice, Given, Then, When } from './world';

const SECOND_MS = 1_000;

async function writeChecked(
  w: SyncWorld,
  actor: string,
  title: string,
  body: string
): Promise<void> {
  const id = await ensureDevice(w, app(actor));
  await w.s.apply(syncCommands.domain, {
    clientId: id,
    mutation: pendingNote.name,
    args: { id: title, title, body },
    pending: true,
  });
}

async function answer(w: SyncWorld, actor: string): Promise<void> {
  await w.s.until((s) => lastMutationSettled(s, actor), {
    maxMs: SETTLE_MS,
    pred: (settled) => settled,
  });
}

When(
  '{actor} writes the checked note {string} saying {string}',
  (w, actor: string, title: string, body: string) =>
    writeChecked(w, actor, title, body)
);

Given(
  '{actor} has written the checked note {string} saying {string}',
  async (w, actor: string, title: string, body: string) => {
    await writeChecked(w, actor, title, body);
    await answer(w, actor);
    expect(await w.s.read(lastMutationOk, actor)).toBe(true);
  }
);

Given('a minute has passed', (w) => w.s.advanceTime(60 * SECOND_MS));

Given(
  '{actor} has written the checked note {string} saying {string} and left the app at once',
  async (w, actor: string, title: string, body: string) => {
    await writeChecked(w, actor, title, body);
    await w.s.apply(syncCommands.background, actor);
    expect(await w.s.read(lastMutationSettled, actor)).toBe(false);
  }
);

When(
  '{actor} comes back to the app after the refusal',
  async (w, actor: string) => {
    await answer(w, actor);
    expect(await w.s.read(lastMutationOk, actor)).toBe(false);
    await w.s.apply(syncCommands.foreground, actor);
  }
);

Then(
  '{actor} sees the note {string} saying {string} within a second',
  async (w, actor: string, title: string, body: string) => {
    const note = await w.s.until((s) => liveNote(s, actor, title), {
      maxMs: SECOND_MS,
      pred: (row) => row?.deletedAt === null && row.body === body,
    });
    expect(note).toMatchObject({ title, body, deletedAt: null });
  }
);

Then(
  '{actor}\'s app says the note "Groceries" is still saving',
  async (w, actor: string) => {
    expect(await w.s.read(lastMutationSettled, actor)).toBe(false);
  }
);

Then(
  '{actor}\'s app says the note "Groceries" is saved',
  async (w, actor: string) => {
    await answer(w, actor);
    expect(await w.s.read(lastMutationOk, actor)).toBe(true);
    const id = await w.s.read(lastMutationId, actor);
    if (id === null) throw new Error(`${actor} has no saved write`);
    expect(await w.s.read(outcome, actor, id)).toBe('confirmed');
  }
);

Then(
  '{actor} never sees the note {string} saying {string}',
  async (w, actor: string, title: string, body: string) => {
    await w.s.never((s) => liveNote(s, actor, title), {
      forMs: SETTLE_MS,
      stepMs: 1,
      pred: (note) => note?.deletedAt === null && note.body === body,
    });
  }
);

Then(
  '{actor}\'s app says the note "Groceries" was refused',
  async (w, actor: string) => {
    await answer(w, actor);
    expect(await w.s.read(lastMutationOk, actor)).toBe(false);
    expect(await w.s.read(lastMutationFailures, actor)).toContain('REFUSED');
  }
);

Then(
  "the moment {actor}'s app says the note {string} was refused, it shows the note saying {string}",
  async (w, actor: string, title: string, body: string) => {
    await answer(w, actor);
    expect(await w.s.read(lastMutationOk, actor)).toBe(false);
    const row = await w.s.read(liveNote, actor, title);
    expect(row).toMatchObject({ title, body, deletedAt: null });
  }
);
