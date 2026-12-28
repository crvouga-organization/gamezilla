import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { PRUNE_EVERY_MINUTES } from '@product/app-root-server/scheduled-outbox-round';
import { NO_TROUBLE, write } from './database';
import type { Setting, Stage } from './stage';
import { nowOn, onStage } from './stage';

export type Circumstances = {
  readonly isDisturbed: boolean;
  readonly catchesUp: boolean;
};

export type FollowUps = {
  readonly withheld: RegExp | null;
  readonly needsARound: boolean;
  readonly isTried: (saves: number, circumstances: Circumstances) => boolean;
};

const CLAIMS_DELIVERIES = /^\s*UPDATE outbox_deliveries\s+SET claimed_until/;
const CLAIMS_ANY_FOLLOW_UP =
  /^\s*UPDATE (?:outbox_deliveries\s+SET claimed_until|sync_engine_operations\s+SET status = \?, lease_owner)/;

const AFTER_EACH_ONE: FollowUps = {
  withheld: null,
  needsARound: false,
  isTried: () => true,
};
const AFTER_THE_LAST_ONE: FollowUps = {
  withheld: CLAIMS_DELIVERIES,
  needsARound: true,
  isTried: (saves) => saves !== 1,
};
const IN_LATER_ROUNDS: FollowUps = {
  withheld: CLAIMS_ANY_FOLLOW_UP,
  needsARound: false,
  isTried: (saves, { isDisturbed, catchesUp }) =>
    saves > 0 && isDisturbed && catchesUp,
};

export const FOLLOW_UPS = [
  AFTER_EACH_ONE,
  AFTER_THE_LAST_ONE,
  IN_LATER_ROUNDS,
] as const;

const claimingNone = (inner: SqlClient, claims: RegExp): SqlClient => ({
  connect: () => inner.connect(),
  disconnect: () => inner.disconnect(),
  prepare: (query) => inner.prepare(query),
  run: (query) => inner.run(query),
  query: (query) =>
    claims.test(query.strings.join('?'))
      ? Promise.resolve([])
      : inner.query(query),
  transaction: (work, mode) => inner.transaction(work, mode),
});

const withoutFollowUps = (client: SqlClient, claims: RegExp): SqlClient => ({
  ...claimingNone(client, claims),
  transaction: (work, mode) =>
    client.transaction((tx) => work(claimingNone(tx, claims)), mode),
});

export function withholding(
  setting: Setting,
  { withheld }: FollowUps
): Setting {
  if (withheld === null) return setting;
  const { point, parts } = setting;
  return {
    point,
    parts: {
      ...parts,
      connection: (client) =>
        withoutFollowUps(parts.connection(client), withheld),
    },
  };
}

function freeDrainRoundHeldByStoppedRound({
  place,
  session,
}: Stage): Promise<void> {
  const nowIso = new Date(session.ports.clock.now()).toISOString();
  return write(
    place.database,
    sql`UPDATE outbox_drain_rounds SET held_until = ${nowIso} WHERE id = 'scheduled'`
  );
}

async function runARound(setting: Setting, stage: Stage): Promise<void> {
  await onStage(setting, { stage, trouble: NO_TROUBLE }, (service) =>
    service.background()
  );
}

export async function runTheNextRound(
  setting: Setting,
  stage: Stage,
  atMs: number
): Promise<void> {
  await stage.session.advanceTime(Math.max(0, atMs - nowOn(stage)));
  await freeDrainRoundHeldByStoppedRound(stage);
  await runARound(setting, stage);
}

const CATCHES_UP_AFTER_MS = [30_000, 65_000, 5.5 * 60_000, 60_000] as const;
const RETENTION_CADENCE_MS = PRUNE_EVERY_MINUTES * 60_000;

export async function catchUp(setting: Setting, stage: Stage): Promise<void> {
  for (const passes of CATCHES_UP_AFTER_MS) {
    await stage.session.advanceTime(passes);
    await runARound(setting, stage);
  }
  await stage.session.advanceTime(
    RETENTION_CADENCE_MS - (nowOn(stage) % RETENTION_CADENCE_MS)
  );
  await runARound(setting, stage);
}
