import { actorLocalSql } from '@product/app-harness/identity';
import type { HarnessWorld } from '@product/app-harness/spec-world';
import type { JourneyWorld } from '@product/runtime-harness/journey-types';
import { registerSokobanRecovery } from '@product/runtime-harness/sokoban-recovery.steps';

registerSokobanRecovery<HarnessWorld & JourneyWorld>((w) =>
  w.s.read((s) => {
    const db = actorLocalSql(s, 'alice');
    if (!db) throw new Error('Alice has no local database');
    return db;
  })
);
