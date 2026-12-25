import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ObjectStoreImplInMemory } from '@platform/object-store-shared/impl-in-memory';
import { installDebugRecording } from '@product/feedback-client/debug-recording';
import { BugReportStorage } from '@product/feedback-client/storage';
import { createDebugBuffer } from '@product/feedback-shared/debug-buffer';

test('startup reference reaches durable feedback trail without telemetry', async () => {
  const { clock, timers } = createHarnessClock();
  const store = new ObjectStoreImplInMemory();
  const storage = new BugReportStorage(store, () => 'unused-id');
  const debug = createDebugBuffer({ clock });
  let saved = Promise.resolve();
  const dispose = installDebugRecording({
    window,
    document,
    debug,
    timers,
    applicationErrorEvent: 'product-crash',
    onKeep: () => {
      saved = storage.saveTrail(debug.snapshot());
    },
  });
  try {
    document.dispatchEvent(
      new CustomEvent('product-crash', {
        detail: 'App startup failed. Reference: c361365-1f0e8a2b',
      })
    );
    await saved;
    const reopened = new BugReportStorage(store, () => 'unused-id');
    expect((await reopened.loadTrail()).map((event) => event.text)).toContain(
      'App startup failed. Reference: c361365-1f0e8a2b'
    );
  } finally {
    dispose();
  }
});
