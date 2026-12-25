import type { JourneyWorld } from '@product/app-shell-harness/journey-types';
import { registerSokobanRecovery } from '@product/app-shell-harness/sokoban-recovery.steps';
import { actorLocalSql } from '@product/test-world-harness/identity';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

registerSokobanRecovery<HarnessWorld & JourneyWorld>((w) =>
  w.s.read((s) => {
    const db = actorLocalSql(s, 'alice');
    if (!db) throw new Error('Alice has no local database');
    return db;
  })
);
