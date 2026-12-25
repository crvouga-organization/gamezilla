import { expect, test } from 'bun:test';
import { CancelScheduleEffect } from '@pkgs/room-root-shared-ts/builtin';
import {
  type CommittedLogBlobs,
  type CommittedLogManifest,
  createSegmentedCommittedLog,
} from '@pkgs/room-root-shared-ts/segmented-committed-log';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';

function storage() {
  const segments = new Map<number, LogEntry[]>();
  let manifest: CommittedLogManifest | null = null;
  const blobs: CommittedLogBlobs = {
    async readManifest() {
      return manifest;
    },
    async writeManifest(next) {
      manifest = next;
    },
    async removeManifest() {
      manifest = null;
    },
    async readSegment(index) {
      return segments.get(index)?.slice() ?? null;
    },
    async writeSegment(index, entries) {
      segments.set(index, entries.slice());
    },
    async removeSegment(index) {
      segments.delete(index);
    },
  };
  return { blobs, segments, open: () => createSegmentedCommittedLog(blobs, 2) };
}

const entries = Array.from({ length: 7 }, (_, i) => ({
  seq: 41 + i,
  event: CancelScheduleEffect({ id: String(i) }),
}));
test('committed replay survives restarts at every segment boundary and clears on reset', async () => {
  for (let cut = 0; cut <= entries.length; cut++) {
    const { blobs, open, segments } = storage();
    await open().appendCommitted(entries.slice(0, cut));
    await open().appendCommitted(entries.slice(cut));
    const live = open();
    expect(await live.loadCommitted()).toEqual({ lastSeq: 47, entries });
    expect(await blobs.readManifest()).toEqual({ lastSeq: 47, segments: 4 });
    await live.resetCommitted();
    expect(await open().loadCommitted()).toEqual({ lastSeq: 0, entries: [] });
    expect(segments.size).toBe(0);
    expect(await blobs.readManifest()).toBeNull();
  }
});
test('missing, orphaned or discontinuous segments reset local replay before fresh entries arrive', async () => {
  for (const kind of ['missing', 'orphan', 'gap', 'duplicate']) {
    const { blobs, segments, open } = storage();
    await open().appendCommitted(entries);
    if (kind === 'missing') segments.delete(1);
    if (kind === 'orphan') await blobs.removeManifest();
    if (kind === 'gap') segments.set(2, entries.slice(5, 6));
    if (kind === 'duplicate') segments.set(1, entries.slice(1, 4));
    const log = open();
    expect(await log.loadCommitted()).toEqual({ lastSeq: 0, entries: [] });
    expect(segments.size).toBe(0);
    expect(await blobs.readManifest()).toBeNull();
    await log.appendCommitted(entries);
    expect(await open().loadCommitted()).toEqual({ lastSeq: 47, entries });
  }
});
