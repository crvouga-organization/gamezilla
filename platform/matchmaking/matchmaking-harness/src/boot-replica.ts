import { asSeededRng } from '@platform/test-runtime-shared/rng';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { Matchmaking } from '@platform/matchmaking-shared/matchmaking';
import type { MatchmakingSchema } from '@platform/matchmaking-shared/schema';
import { MatchmakingImplSql } from '@platform/matchmaking-sql-server/matchmaking';
import type { SqlClient } from '@platform/sql-client-shared/interface';

function createSeededCreateId(random: () => number): () => string {
  return () => {
    const bytes = new Uint8Array(16);
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(random() * 256);
    }
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}

export async function startReplica(
  session: Session,
  sqlClient: SqlClient,
  id: string,
  schema: MatchmakingSchema
): Promise<Matchmaking> {
  const rng = asSeededRng(session.ports.rng).fork(`replica:${id}`);
  const mm = new MatchmakingImplSql({
    sqlClient,
    schema,
    tuning: {
      now: () => session.ports.clock.now(),
      createId: createSeededCreateId(rng.random),
    },
  });
  await mm.ready();
  return mm;
}
